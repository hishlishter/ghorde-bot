import { randomUUID } from 'node:crypto';
import { ChannelType, MessageFlags } from 'discord.js';
import { AuctionError } from '../lib/errors.js';
import {
  isExpiredInteractionError,
  respondToInteraction,
} from '../lib/interaction-response.js';
import { findChdDiscount, loadChdDiscounts, loadChdNickAliases } from '../lib/chd-discounts.js';
import {
  closeLot,
  formatGold,
  maxDeadlineFor,
  nextWednesdayDeadline,
  placeBid,
} from '../lib/auction.js';
import {
  AUCTION_CREATE_BANNER_BUTTON_ID,
  AUCTION_CREATE_BANNER_MODAL_ID,
  AUCTION_CREATE_BUTTON_ID,
  AUCTION_CREATE_MODAL_ID,
  auctionTypeLabel,
  buildAuctionCreateModal,
  buildAuctionCreatedNotice,
  buildAuctionPanelComponents,
  buildAuctionPanelEmbed,
  buildAuctionLogSummaryEmbed,
  buildAuctionSummaryEmbed,
  buildLotComponents,
  buildLotEmbed,
} from '../lib/auction-ui.js';
import { upsertChannelMessage } from '../lib/panel-message.js';

const timers = new Map();
const closingLots = new Set();
const biddingLots = new Set();
const MAX_LOTS = 20;
const LOT_MESSAGE_ATTEMPTS = 3;
const LOT_MESSAGE_RETRY_DELAY_MS = 1000;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function updateLotMessage(
  client,
  auction,
  lot,
  logger,
  {
    attempts = LOT_MESSAGE_ATTEMPTS,
    retryDelayMs = LOT_MESSAGE_RETRY_DELAY_MS,
    warning = 'Не удалось обновить сообщение лота',
  } = {},
) {
  if (!client?.channels?.fetch || !lot?.messageId) return false;

  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const channel = await client.channels.fetch(auction.channelId);
      const message = await channel.messages.fetch(lot.messageId);
      await message.edit({
        embeds: [buildLotEmbed(lot, { type: auction.type })],
        components: buildLotComponents(lot),
        allowedMentions: { parse: [] },
      });
      return true;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await delay(retryDelayMs * attempt);
    }
  }

  logger.warn({ err: lastError, lotId: lot.id, attempts }, warning);
  return false;
}

function isAuctionAdminChannel(interaction, config) {
  return interaction.channelId === config.auctionAdminChannelId;
}

async function requireAuctionAdminChannel(interaction, config) {
  if (isAuctionAdminChannel(interaction, config)) return true;
  await interaction.reply({
    content: '⛔ Создавать аукцион можно только в админ-канале.',
    flags: MessageFlags.Ephemeral,
  });
  return false;
}

export async function ensureAuctionPanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.auctionAdminChannelId);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    throw new Error('AUCTION_ADMIN_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = {
    embeds: [
      buildAuctionPanelEmbed({
        minBid: config.auctionMinBid,
        bidStep: config.auctionBidStep,
        bannerMinBid: config.bannerAuctionMinBid ?? 500000,
        bannerBidStep: config.bannerAuctionBidStep ?? 100000,
      }),
    ],
    components: buildAuctionPanelComponents(),
    allowedMentions: { parse: [] },
  };
  const meta = store.getPanel();
  const message = await upsertChannelMessage(
    channel,
    meta.panelChannelId === channel.id ? meta.panelMessageId : null,
    payload,
  );

  await store.setPanel(channel.id, message.id);
  logger.info({ messageId: message.id }, 'Панель аукциона опубликована');
}

export async function handleAuctionCreateButton(interaction, ctx) {
  const { config, auctionStore } = ctx;
  if (!auctionStore) return;
  if (!(await requireAuctionAdminChannel(interaction, config))) return;
  const type = interaction.customId === AUCTION_CREATE_BANNER_BUTTON_ID ? 'banner' : 'champion';

  if (auctionStore.getActiveAuction(type)) {
    await interaction.reply({
      content: `⚠️ Сейчас уже идёт активный аукцион ${auctionTypeLabel(type)}. Дождитесь его закрытия.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.showModal(buildAuctionCreateModal(type));
}

export async function handleAuctionCreateModal(interaction, ctx) {
  const { config, client, auctionStore, logger } = ctx;
  if (!auctionStore) return;
  if (!(await requireAuctionAdminChannel(interaction, config))) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const type =
    interaction.customId === AUCTION_CREATE_BANNER_MODAL_ID ? 'banner' : 'champion';
  const minBid = type === 'banner' ? config.bannerAuctionMinBid ?? 500000 : config.auctionMinBid;
  const bidStep = type === 'banner' ? config.bannerAuctionBidStep ?? 100000 : config.auctionBidStep;
  const auctionChannelId =
    type === 'banner' ? config.bannerAuctionChannelId : config.auctionChannelId;

  const rawCount = interaction.fields.getTextInputValue('lots');
  const count = Number(rawCount);
  if (!Number.isInteger(count) || count < 1 || count > MAX_LOTS) {
    await interaction.editReply({ content: `⚠️ Укажите количество от 1 до ${MAX_LOTS}.` });
    return;
  }
  if (auctionStore.getActiveAuction(type)) {
    await interaction.editReply({ content: '⚠️ Активный аукцион уже существует.' });
    return;
  }

  const channel = await client.channels.fetch(auctionChannelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    await interaction.editReply({ content: '⚠️ Канал аукциона не найден или не является текстовым.' });
    return;
  }

  const baseDeadline = nextWednesdayDeadline();
  const maxDeadline = maxDeadlineFor(baseDeadline);
  const auctionId = randomUUID();
  const lots = Array.from({ length: count }, () => ({ id: randomUUID() }));
  const posted = [];

  try {
    for (const lot of lots) {
      const placeholder = {
        id: lot.id,
        number: lots.indexOf(lot) + 1,
        minBid,
        step: bidStep,
        currentBid: null,
        currentBidderId: null,
        currentBidderName: null,
        closesAt: baseDeadline.toISOString(),
        status: 'active',
      };
      const message = await channel.send({
        embeds: [buildLotEmbed(placeholder, { type })],
        components: buildLotComponents(placeholder),
        allowedMentions: { parse: [] },
      });
      posted.push({ lotId: lot.id, messageId: message.id });
    }

    const auction = await auctionStore.createAuction({
      id: auctionId,
      guildId: config.guildId,
      channelId: auctionChannelId,
      baseDeadline: baseDeadline.toISOString(),
      maxDeadline: maxDeadline.toISOString(),
      minBid,
      bidStep,
      lots: lots.map((lot) => ({
        id: lot.id,
        messageId: posted.find((item) => item.lotId === lot.id)?.messageId ?? null,
      })),
    }, type);

    for (const lot of auction.lots) {
      scheduleLot(client, config, auctionStore, logger, auction, lot);
    }

    await interaction.editReply({
      content: `${buildAuctionCreatedNotice(auction)}\nЛоты опубликованы в <#${auctionChannelId}>.`,
    });
    logger.info({ auctionId, type, lots: auction.lots.length }, 'Аукцион создан');
  } catch (error) {
    for (const item of posted) {
      const message = await channel.messages.fetch(item.messageId).catch(() => null);
      await message?.delete().catch(() => {});
    }
    logger.error({ err: error, auctionId }, 'Не удалось создать аукцион');
    await interaction.editReply({ content: '⚠️ Не удалось создать аукцион. Проверьте права бота.' });
  }
}

function scheduleLot(client, config, store, logger, auction, lot) {
  const previous = timers.get(lot.id);
  if (previous) clearTimeout(previous);

  // Всегда планируем закрытие через таймер, даже если дедлайн уже наступил:
  // прямой вызов closeAuctionLot изнутри самого closeAuctionLot упрётся
  // в closingLots и лот останется активным навсегда.
  const delay = Math.max(0, Date.parse(lot.closesAt) - Date.now());
  const timer = setTimeout(() => {
    if (timers.get(lot.id) === timer) timers.delete(lot.id);
    void closeAuctionLot(client, config, store, logger, auction.id, lot.id);
  }, delay);
  timer.unref?.();
  timers.set(lot.id, timer);
}

export async function scheduleAuctionTimers(client, config, store, logger, type = 'champion') {
  const auction = store.getActiveAuction(type);
  if (!auction) return;
  for (const lot of auction.lots) {
    if (lot.status === 'active') scheduleLot(client, config, store, logger, auction, lot);
  }
}

export async function handleAuctionBidButton(interaction, ctx) {
  const { config, client, auctionStore, logger } = ctx;
  if (!auctionStore) return;
  const lotId = interaction.customId.split(':').slice(2).join(':');

  if (biddingLots.has(lotId)) {
    await interaction.reply({
      content: '⏳ Ставка уже обрабатывается, подождите секунду.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  biddingLots.add(lotId);
  let current = null;
  try {
    // Сразу подтверждаем нажатие: ставка и обновление сообщения лота
    // могут занять больше 3 секунд, отведённых Discord.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const found = auctionStore.findLot(lotId);
    if (!found || found.auction.status !== 'active') {
      throw new AuctionError('Лот не найден или аукцион закрыт.', 'NOT_FOUND');
    }
    current = found;

    const {
      auction,
      lot,
      extended,
      previousBidderId,
      previousBid,
    } = await placeBid(auctionStore, {
      lotId,
      user: {
        id: interaction.user.id,
        name: interaction.member?.displayName ?? interaction.user.username,
      },
    });
    current = { auction, lot };

    scheduleLot(client, config, auctionStore, logger, auction, lot);

    await respondToInteraction(
      interaction,
      {
        content: [
          `✅ Ставка ${formatGold(lot.currentBid)} принята. Вы лидируете в лоте #${lot.number}.`,
          extended ? `⏳ Лот продлён до <t:${Math.floor(Date.parse(lot.closesAt) / 1000)}:t>.` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      },
      logger,
    );

    await updateLotMessage(client, auction, lot, logger);

    if (previousBidderId && previousBidderId !== interaction.user.id) {
      void notifyOutbid(client, logger, {
        previousBidderId,
        previousBid,
        lot,
        auction,
      });
    }
  } catch (error) {
    if (isExpiredInteractionError(error)) throw error;
    if (error instanceof AuctionError) {
      await respondToInteraction(interaction, { content: `⚠️ ${error.message}` }, logger);
      if (error.code === 'ALREADY_LEADING' && current) {
        await updateLotMessage(client, current.auction, current.lot, logger, {
          warning: 'Не удалось обновить сообщение лота после повторной попытки',
        });
      }
      return;
    }
    logger.error({ err: error, lotId }, 'Ошибка ставки');
    await respondToInteraction(
      interaction,
      { content: '⚠️ Не удалось сделать ставку. Попробуйте ещё раз.' },
      logger,
    );
  } finally {
    biddingLots.delete(lotId);
  }
}

async function notifyOutbid(client, logger, { previousBidderId, previousBid, lot, auction }) {
  try {
    const user = await client.users.fetch(previousBidderId);
    const link = `https://discord.com/channels/${auction.guildId}/${auction.channelId}/${lot.messageId}`;
    await user.send({
      content: [
        `⚠️ Вашу ставку в лоте #${lot.number} перебили.`,
        `Ваша ставка: ${formatGold(previousBid)}.`,
        `Сейчас лидирует ставка: ${formatGold(lot.currentBid)}.`,
        `Лот: ${link}`,
      ].join('\n'),
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.warn({ err: error, previousBidderId, lotId: lot.id }, 'Не удалось уведомить перебитого участника');
  }
}

async function sendSummary(client, channelId, auction, logger, discountLookup = null, forLog = false) {
  if (!channelId) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) {
    logger.warn({ auctionId: auction.id, channelId }, 'Канал для итогов аукциона не найден');
    return;
  }
  await channel
    .send({
      embeds: [
        forLog
          ? buildAuctionLogSummaryEmbed(auction, discountLookup)
          : buildAuctionSummaryEmbed(auction, discountLookup),
      ],
      allowedMentions: { parse: [] },
    })
    .catch((error) => logger.warn({ err: error, auctionId: auction.id }, 'Не удалось отправить итоги аукциона'));
}

async function finalizeAuction(client, config, logger, auction) {
  const records = await loadChdDiscounts(config.chdDiscountsFile);
  const aliases = await loadChdNickAliases(config.chdNickAliasesFile);
  const discountLookup = (nick) => findChdDiscount(records, nick, aliases)?.discount ?? 0;
  const channel = await client.channels.fetch(auction.channelId).catch(() => null);
  if (channel?.isTextBased()) {
    for (const lot of auction.lots) {
      if (!lot.messageId) continue;
      const message = await channel.messages.fetch(lot.messageId).catch(() => null);
      await message?.delete().catch((error) => {
        logger.warn({ err: error, lotId: lot.id }, 'Не удалось удалить сообщение лота');
      });
    }
  }

  await sendSummary(client, auction.channelId, auction, logger, discountLookup);
  if (config.auctionLogChannelId && config.auctionLogChannelId !== auction.channelId) {
    await sendSummary(client, config.auctionLogChannelId, auction, logger, discountLookup, true);
  }
}

export async function closeAuctionLot(client, config, auctionStore, logger, auctionId, lotId) {
  if (closingLots.has(lotId)) return;
  closingLots.add(lotId);
  let retry = false;

  try {
    const result = await closeLot(auctionStore, { lotId });
    if (!result.changed || !result.lot) {
      const current = auctionStore.findLot(lotId);
      if (current?.lot.status === 'active') {
        scheduleLot(client, config, auctionStore, logger, current.auction, current.lot);
      }
      return;
    }

    const { auction, lot } = result;
    const channel = await client.channels.fetch(auction.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      if (lot.messageId) {
        const message = await channel.messages.fetch(lot.messageId).catch(() => null);
        await message
          ?.edit({
            embeds: [buildLotEmbed(lot, { closed: true, type: auction.type })],
            components: buildLotComponents({ ...lot, status: 'closed' }),
            allowedMentions: { parse: [] },
          })
          .catch(() => {});
      }
    }

    if (lot.currentBidderId) {
      const user = await client.users.fetch(lot.currentBidderId).catch(() => null);
      await user
        ?.send({
          content: `🏆 Вы выиграли лот #${lot.number} «${
            auction.type === 'banner' ? 'Знамя 3 поколения' : 'Чемпионская накидка'
          }» со ставкой ${formatGold(lot.currentBid)}. Свяжитесь с офицером гильдии для оплаты и получения предмета.`,
        })
        .catch(() => {});
    }

    const hasActiveLots = auction.lots.some((item) => item.status === 'active');
    if (!hasActiveLots) {
      const { auction: finished } = await auctionStore.updateAuction((draft) => {
        draft.status = 'closed';
        draft.summaryPosted = true;
        return { changed: true };
      }, auction.type);
      await finalizeAuction(client, config, logger, finished);
    }

    logger.info({ auctionId, lotId, winner: lot.currentBidderId }, 'Лот аукциона закрыт');
  } catch (error) {
    logger.error({ err: error, auctionId, lotId }, 'Ошибка закрытия лота');
    retry = auctionStore.findLot(lotId)?.lot.status === 'active';
  } finally {
    closingLots.delete(lotId);
    // Не удаляем timers.get(lotId): если лот был перенесён на новый дедлайн,
    // там уже лежит свежий таймер, который должен продолжить работу.
    if (retry) {
      const timer = setTimeout(() => {
        if (timers.get(lotId) === timer) timers.delete(lotId);
        void closeAuctionLot(client, config, auctionStore, logger, auctionId, lotId);
      }, 30_000);
      timer.unref?.();
      timers.set(lotId, timer);
    }
  }
}

async function refreshLotMessages(client, auction, logger) {
  const channel = await client.channels.fetch(auction.channelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  for (const lot of auction.lots) {
    if (lot.status !== 'active' || Date.parse(lot.closesAt) <= Date.now()) continue;
    if (!lot.messageId) continue;
    const message = await channel.messages.fetch(lot.messageId).catch(() => null);
    if (!message) {
      logger.warn({ lotId: lot.id, messageId: lot.messageId }, 'Сообщение лота не найдено');
      continue;
    }
    await message
      .edit({
        embeds: [buildLotEmbed(lot, { type: auction.type })],
        components: buildLotComponents(lot),
        allowedMentions: { parse: [] },
      })
      .catch((error) => logger.warn({ err: error, lotId: lot.id }, 'Не удалось обновить лот после перезапуска'));
  }
}

export async function restoreAuction(client, config, auctionStore, logger) {
  try {
    await ensureAuctionPanel(client, config, auctionStore, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось восстановить панель аукциона');
  }

  try {
    for (const type of ['champion', 'banner']) {
      const auction = auctionStore.getAuction(type);
      if (!auction) continue;

      if (auction.status === 'closed') {
        if (!auction.summaryPosted) {
          await finalizeAuction(client, config, logger, auction);
          await auctionStore.updateAuction((draft) => {
            draft.summaryPosted = true;
            return { changed: true };
          }, type);
        }
        continue;
      }

      if (!auction.lots.some((lot) => lot.status === 'active')) {
        const { auction: finished } = await auctionStore.updateAuction((draft) => {
          draft.status = 'closed';
          draft.summaryPosted = true;
          return { changed: true };
        }, type);
        await finalizeAuction(client, config, logger, finished);
        continue;
      }

      await refreshLotMessages(client, auction, logger);
      await scheduleAuctionTimers(client, config, auctionStore, logger, type);
    }
  } catch (error) {
    logger.error({ err: error }, 'Не удалось восстановить таймеры аукциона');
  }
}

export {
  AUCTION_CREATE_BANNER_BUTTON_ID,
  AUCTION_CREATE_BANNER_MODAL_ID,
  AUCTION_CREATE_BUTTON_ID,
  AUCTION_CREATE_MODAL_ID,
};
