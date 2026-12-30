import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
} from 'discord.js';
import { formatGold, nextBidAmount } from './auction.js';

export const AUCTION_CREATE_BUTTON_ID = 'auction:create';
export const AUCTION_CREATE_MODAL_ID = 'auction:create-modal';
export const AUCTION_CREATE_BANNER_BUTTON_ID = 'auction:create-banner';
export const AUCTION_CREATE_BANNER_MODAL_ID = 'auction:create-banner-modal';
const CHAMP_CAPE_EMOJI = '<:ChampCape:1580329483930702004>';
const T3_BANNER_EMOJI = '<:T3Banner:1580329597982085262>';

export function auctionTypeLabel(type) {
  return type === 'banner' ? 'знамён' : 'чемпионок';
}

export function buildAuctionPanelEmbed({ minBid = 200000, bidStep = 100000, bannerMinBid = 500000, bannerBidStep = 100000 } = {}) {
  return new EmbedBuilder()
    .setColor(0x9b59b6)
    .setTitle('Аукционы')
    .setDescription(
      [
        'Нажмите кнопку, укажите количество лотов — бот создаст их в соответствующем канале.',
        '',
        `${CHAMP_CAPE_EMOJI} **Чемпионские накидки**`,
        `• минимальная ставка — ${formatGold(minBid)};`,
        `• шаг — ${formatGold(bidStep)};`,
        '',
        `${T3_BANNER_EMOJI} **Знамёна 3-го поколения**`,
        `• минимальная ставка — ${formatGold(bannerMinBid)};`,
        `• шаг — ${formatGold(bannerBidStep)};`,
        '',
        '• закрытие — среда, 22:00 МСК;',
        '• ставка в последние 5 минут продлевает лот на 5 минут, максимум до 22:15.',
      ].join('\n'),
    )
    .setFooter({ text: 'Чемпионки и знамёна можно вести одновременно' });
}

export function buildAuctionPanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(AUCTION_CREATE_BUTTON_ID)
        .setLabel('Создать аукцион чемпионок')
        .setEmoji(CHAMP_CAPE_EMOJI)
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(AUCTION_CREATE_BANNER_BUTTON_ID)
        .setLabel('Создать аукцион знамён')
        .setEmoji(T3_BANNER_EMOJI)
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

export function buildAuctionCreateModal(type = 'champion') {
  const input = new TextInputBuilder()
    .setCustomId('lots')
    .setLabel(type === 'banner' ? 'Сколько знамён' : 'Сколько чемпионских накидок')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Например: 5')
    .setMinLength(1)
    .setMaxLength(2)
    .setRequired(true);

  return new ModalBuilder()
    .setCustomId(
      type === 'banner' ? AUCTION_CREATE_BANNER_MODAL_ID : AUCTION_CREATE_MODAL_ID,
    )
    .setTitle(type === 'banner' ? 'Создать аукцион знамён' : 'Создать аукцион чемпионок')
    .addComponents(new ActionRowBuilder().addComponents(input));
}

export function buildLotEmbed(lot, { closed = false, type = 'champion' } = {}) {
  const isClosed = closed || lot.status === 'closed';
  const leader = lot.currentBidderName
    ? `${isClosed ? '🏆' : '🟢'} **${escapeMarkdown(lot.currentBidderName)}**`
    : '—';
  const current = lot.currentBid === null ? '—' : formatGold(lot.currentBid);
  const closeTs = Math.floor(Date.parse(lot.closesAt) / 1000);
  const emoji = type === 'banner' ? T3_BANNER_EMOJI : CHAMP_CAPE_EMOJI;
  const name = type === 'banner' ? 'Знамя 3 поколения' : 'Чемпионская накидка';

  return new EmbedBuilder()
    .setColor(isClosed ? 0x95a5a6 : lot.currentBidderName ? 0x57f287 : 0xf1c40f)
    .setTitle(`${emoji} Лот #${lot.number} — ${name}`)
    .setDescription(
      isClosed
        ? '🔒 Лот закрыт.'
        : 'Ставка принимается кнопкой ниже. Перебить свою же ставку нельзя.',
    )
    .addFields(
      { name: 'Минимальная ставка', value: formatGold(lot.minBid), inline: true },
      { name: 'Шаг', value: `+${formatGold(lot.step)}`, inline: true },
      { name: 'Текущая ставка', value: current, inline: true },
      { name: 'Лидер', value: leader, inline: true },
      {
        name: isClosed ? 'Закрыт' : 'Закрытие',
        value: `<t:${closeTs}:f> (<t:${closeTs}:R>)`,
        inline: false,
      },
    )
    .setFooter({ text: `Лот ${lot.number}` });
}

export function buildLotComponents(lot) {
  const isOpen = lot.status === 'active';

  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`auction:bid:${lot.id}`)
        .setLabel(
          isOpen
            ? `Ставка ${formatGold(nextBidAmount(lot))}`
            : 'Лот закрыт',
        )
        .setStyle(isOpen ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(!isOpen),
    ),
  ];
}

export function buildLotClosedNotice(lot) {
  if (!lot.currentBid) {
    return `🏁 Лот #${lot.number} закрыт без ставок.`;
  }
  return `🏁 Лот #${lot.number} закрыт. Победитель: **${escapeMarkdown(
    lot.currentBidderName,
  )}**, ставка ${formatGold(lot.currentBid)}.`;
}

export function buildAuctionCreatedNotice(auction) {
  return `🏆 Аукцион ${auctionTypeLabel(auction.type)} создан: **${auction.lots.length}** лот(ов). Закрытие: <t:${Math.floor(
    Date.parse(auction.baseDeadline) / 1000,
  )}:f>.`;
}

export function buildAuctionLogEmbed(auction, lot) {
  return new EmbedBuilder()
    .setColor(lot.currentBid ? 0x57f287 : 0x95a5a6)
    .setTitle(`Лот #${lot.number}: итог`)
    .setDescription(buildLotClosedNotice(lot))
    .addFields(
      { name: 'Аукцион', value: `\`${auction.id}\`` },
      { name: 'Закрытие', value: `<t:${Math.floor(Date.parse(lot.closedAt ?? lot.closesAt) / 1000)}:f>` },
    )
    .setTimestamp(new Date(lot.closedAt ?? Date.now()));
}

function auctionCompletedDate(auction) {
  const completionTimes = auction.lots
    .map((lot) => Date.parse(lot.closedAt ?? lot.closesAt))
    .filter((value) => Number.isFinite(value));
  const completedAt = completionTimes.length > 0
    ? new Date(Math.max(...completionTimes))
    : new Date();
  return completedAt.toLocaleDateString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function buildAuctionSummaryEmbed(auction, discountLookup = null) {
  const winners = auction.lots
    .filter((lot) => lot.currentBidderId && lot.currentBid)
    .sort((a, b) => a.number - b.number);
  const unsold = auction.lots.length - winners.length;
  const total = winners.reduce((sum, lot) => sum + lot.currentBid, 0);
  const totalDue = winners.reduce((sum, lot) => {
    const discount = Math.max(0, Math.min(30, Number(discountLookup?.(lot.currentBidderName) ?? 0)));
    return sum + Math.round(lot.currentBid * (100 - discount) / 100);
  }, 0);
  const hasDiscount = winners.some((lot) => {
    const discount = Math.max(0, Math.min(30, Number(discountLookup?.(lot.currentBidderName) ?? 0)));
    return discount > 0;
  });
  const completedDate = auctionCompletedDate(auction);

  const lines = winners.map((lot, index) => {
    const discount = Math.max(0, Math.min(30, Number(discountLookup?.(lot.currentBidderName) ?? 0)));
    const toPay = Math.round(lot.currentBid * (100 - discount) / 100);
    return `${index + 1}. <@${lot.currentBidderId}> — **${formatGold(lot.currentBid)}** (лот #${
      lot.number
    })${discount > 0 ? ` · скидка **${discount}%** → к оплате **${formatGold(toPay)}**` : ''}`;
  });
  if (lines.length === 0) lines.push('Победителей нет.');

  const fields = [
    { name: 'Продано лотов', value: `**${winners.length}**`, inline: true },
    { name: 'Общая сумма', value: `**${formatGold(total)}**`, inline: true },
    { name: 'Не продано', value: `**${unsold}**`, inline: true },
  ];
  if (hasDiscount) {
    fields.push({
      name: 'К оплате со скидками',
      value: `**${formatGold(totalDue)}**`,
      inline: true,
    });
  }

  return new EmbedBuilder()
    .setColor(winners.length > 0 ? 0x57f287 : 0x95a5a6)
    .setTitle(`🏆 Итоги аукциона ${auctionTypeLabel(auction.type)} (${completedDate})`)
    .setDescription(lines.join('\n'))
    .addFields(fields);
}

export function buildAuctionLogSummaryEmbed(auction, discountLookup = null) {
  const winners = auction.lots
    .filter((lot) => lot.currentBidderId && lot.currentBid)
    .sort((a, b) => a.number - b.number);

  const lines = winners.map((lot) => {
    const discount = Math.max(0, Math.min(30, Number(discountLookup?.(lot.currentBidderName) ?? 0)));
    const toPay = Math.round(lot.currentBid * (100 - discount) / 100);
    return `Лот #${lot.number} — <@${lot.currentBidderId}> — **${formatGold(toPay)}**`;
  });
  if (lines.length === 0) lines.push('Победителей нет.');

  return new EmbedBuilder()
    .setColor(winners.length > 0 ? 0x57f287 : 0x95a5a6)
    .setTitle(`🏆 Итоги аукциона ${auctionTypeLabel(auction.type)} · ${auctionCompletedDate(auction)}`)
    .setDescription(lines.join('\n'));
}
