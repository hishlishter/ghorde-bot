import { EmbedBuilder, MessageFlags } from 'discord.js';
import { readTextAttachment } from '../lib/attachments.js';
import { splitDominionSections, tablesToText } from '../lib/stats.js';
import { parseDominionReport, summarizeBattles } from '../lib/dominion-parser.js';
import {
  DOMINION_LEADERS_PREFIX,
  DOMINION_LEADER_PREFIX,
  DOMINION_MAIN_PREFIX,
  DOMINION_RATE_PREFIX,
  DOMINION_TOP_ID,
  DOMINION_VIEW_CD_PREFIX,
  DOMINION_VIEW_OD_PREFIX,
  buildDominionLeaders,
  buildDominionMainComponents,
  buildDominionMainEmbed,
  buildDominionTopEmbed,
  buildLeaderBackComponents,
  buildLeaderBattlesEmbed,
  buildRatingPanelComponents,
  buildRatingPanelEmbed,
} from '../lib/dominion-ui.js';

const processedMessages = new Set();

function isOfficer(interaction) {
  return Boolean(
    interaction.memberPermissions?.has('ManageMessages') ||
      interaction.memberPermissions?.has('ManageGuild'),
  );
}

function allBattles(store, sourceMessageId) {
  return store
    .getCurrentBattles()
    .filter((battle) => battle.sourceMessageId === sourceMessageId);
}

async function sendRatingPanel(client, config, store, logger, { interaction = null, forceNew = false } = {}) {
  const battle = store.getNextUnratedWin();
  const meta = store.getMeta();
  const channel = await client.channels
    .fetch(meta.ratingPanelChannelId ?? config.dominionSourceChannelId)
    .catch(() => null);
  if (!channel?.isTextBased()) return;

  if (!battle) {
    if (meta.ratingPanelMessageId) {
      const message = await channel.messages.fetch(meta.ratingPanelMessageId).catch(() => null);
      await message
        ?.edit({
          content: '✅ Все победные бои ЧД оценены.',
          embeds: [],
          components: [],
        })
        .catch(() => {});
    }
    return;
  }

  const wins = store
    .getCurrentBattles()
    .filter((item) => item.type === 'champion' && item.won && item.rating === null);
  const position = wins.findIndex((item) => item.id === battle.id) + 1;
  const payload = {
    content: '',
    embeds: [buildRatingPanelEmbed(battle, { position, total: wins.length })],
    components: buildRatingPanelComponents(battle),
    allowedMentions: { parse: [] },
  };

  let message = null;
  if (!forceNew && meta.ratingPanelMessageId && meta.ratingPanelChannelId === channel.id) {
    try {
      message = await channel.messages.fetch(meta.ratingPanelMessageId);
    } catch (error) {
      if (Number(error?.code) !== 10008) {
        logger.warn({ err: error, channelId: channel.id }, 'Не удалось получить панель оценки ЧД');
        return;
      }
    }
  }
  if (message) {
    await message.edit(payload).catch((error) => {
      logger.warn({ err: error, channelId: channel.id }, 'Не удалось обновить панель оценки ЧД');
    });
  } else {
    message = await channel.send(payload).catch(() => null);
    if (message) {
      await store.setRatingPanel(channel.id, message.id);
      if (forceNew && meta.ratingPanelMessageId && meta.ratingPanelMessageId !== message.id) {
        const old = await channel.messages.fetch(meta.ratingPanelMessageId).catch(() => null);
        await old?.delete().catch(() => {});
      }
    }
  }
  if (!message) {
    logger.warn({ channelId: channel.id }, 'Не удалось отправить панель оценки ЧД');
  }
  void interaction;
}

export async function handleDominionMessage(message, ctx) {
  const { config, client, logger, dominionStore } = ctx;
  if (!config.dominionSourceChannelId) return;
  if (message.channelId !== config.dominionSourceChannelId) return;
  if (message.author.id === client.user.id) return;
  if (processedMessages.has(message.id)) return;

  const attachmentText = await readTextAttachment(message, logger);
  const content = attachmentText ?? message.content;
  if (!/<(table|tr|td|th)[\s>]/i.test(content)) return;

  processedMessages.add(message.id);
  if (processedMessages.size > 1000) {
    processedMessages.clear();
    processedMessages.add(message.id);
  }

  try {
    const report = parseDominionReport(content, message.id);
    const hasBattles = report.champion.length > 0 || report.ordinary.length > 0;
    const target = await client.channels.fetch(config.dominionTargetId);
    if (!target?.isTextBased()) {
      throw new Error('DOMINION_TARGET_ID не является текстовым каналом или веткой');
    }
    if (target.isThread() && target.archived) {
      await target.setArchived(false, 'Новые бои доминиона');
    }

    if (hasBattles && dominionStore) {
      await dominionStore.addBattles([...report.champion, ...report.ordinary], {
        cdAdvance: 1,
      });
    }

    const date = new Date();
    const stamp = date.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
    if (!hasBattles) {
      const { champion, ordinary } = splitDominionSections(content);
      const embeds = [];
      const addTextEmbeds = (sections, title) => {
        if (sections.length === 0) return;
        tablesToText(sections).forEach((chunk, index) => {
          embeds.push(
            new EmbedBuilder()
              .setColor(0x5865f2)
              .setTitle(index === 0 ? title : `${title} (продолжение)`)
              .setDescription(chunk),
          );
        });
      };
      addTextEmbeds(champion, '🏰 Чемпионский доминион');
      addTextEmbeds(ordinary, '🏰 Обычный доминион');
      if (embeds.length === 0) {
        logger.warn({ messageId: message.id }, 'В сообщении не найдены таблицы доминиона');
        return;
      }
      await target.send({
        content: `🏰 **Бои доминиона**\nИсточник: <#${message.channelId}> • ${message.author.username} • ${stamp}`,
        embeds: embeds.slice(0, 10),
        allowedMentions: { parse: [] },
      });
    } else {
      await target.send({
        content: `🏰 **Бои доминиона**\nИсточник: <#${message.channelId}> • ${message.author.username} • ${stamp}`,
        embeds: [buildDominionMainEmbed(report, message.createdAt)],
        components: buildDominionMainComponents(message.id),
        allowedMentions: { parse: [] },
      });
      await sendRatingPanel(client, config, dominionStore, logger, { forceNew: true });
    }

    await message.react('✅').catch(() => {});
    logger.info(
      {
        messageId: message.id,
        targetId: target.id,
        champion: report.champion.length,
        ordinary: report.ordinary.length,
      },
      'Бои доминиона опубликованы',
    );
  } catch (error) {
    processedMessages.delete(message.id);
    logger.error({ err: error, messageId: message.id }, 'Ошибка публикации доминиона');
    await message.react('⚠️').catch(() => {});
  }
}

export async function handleDominionView(interaction, ctx, type, sourceMessageId) {
  if (!ctx.dominionStore) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const battles = allBattles(ctx.dominionStore, sourceMessageId).filter(
    (battle) => battle.type === type,
  );
  if (battles.length === 0) {
    await interaction.editReply({ content: '⚠️ Бои не найдены.' });
    return;
  }
  const { embed, components } = buildDominionLeaders(battles, type, sourceMessageId);
  await interaction.editReply({ embeds: [embed], components });
}

export async function handleDominionLeader(interaction, ctx, type, sourceMessageId, index) {
  if (!ctx.dominionStore) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const battles = allBattles(ctx.dominionStore, sourceMessageId).filter(
    (battle) => battle.type === type,
  );
  const { leaders } = buildDominionLeaders(battles, type, sourceMessageId);
  const leader = leaders[Number(index)];
  if (!leader) {
    await interaction.editReply({ content: '⚠️ Лидер не найден.' });
    return;
  }
  await interaction.editReply({
    embeds: [buildLeaderBattlesEmbed(battles, leader.leader, type)],
    components: buildLeaderBackComponents(type, sourceMessageId),
  });
}

export async function handleDominionMain(interaction, ctx, sourceMessageId) {
  if (!ctx.dominionStore) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const battles = allBattles(ctx.dominionStore, sourceMessageId);
  const source = await ctx.client.channels
    .fetch(ctx.config.dominionSourceChannelId)
    .then((channel) => channel.messages.fetch(sourceMessageId))
    .catch(() => null);
  await interaction.editReply({
    embeds: [
      buildDominionMainEmbed(
        {
          champion: battles.filter((battle) => battle.type === 'champion'),
          ordinary: battles.filter((battle) => battle.type === 'ordinary'),
        },
        source?.createdAt ?? new Date(),
      ),
    ],
    components: buildDominionMainComponents(sourceMessageId),
  });
}

export async function handleDominionTop(interaction, ctx) {
  if (!ctx.dominionStore) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await interaction.editReply({ embeds: [buildDominionTopEmbed(ctx.dominionStore)] });
}

export async function handleDominionLeadersButton(interaction, ctx) {
  const rest = interaction.customId.slice(DOMINION_LEADERS_PREFIX.length);
  const [type, sourceMessageId] = rest.split(':');
  await handleDominionView(interaction, ctx, type, sourceMessageId);
}

export async function handleDominionLeaderButton(interaction, ctx) {
  const rest = interaction.customId.slice(DOMINION_LEADER_PREFIX.length);
  const [type, sourceMessageId, index] = rest.split(':');
  await handleDominionLeader(interaction, ctx, type, sourceMessageId, index);
}

export async function handleDominionRate(interaction, ctx) {
  if (!ctx.dominionStore) return;
  if (interaction.channelId !== ctx.config.dominionSourceChannelId) {
    await interaction.reply({
      content: '⛔ Оценка доступна только в админ-канале статистики-чд.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!isOfficer(interaction)) {
    await interaction.reply({
      content: '⛔ Оценивать бои могут только офицеры.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const rest = interaction.customId.slice(DOMINION_RATE_PREFIX.length);
  const separator = rest.lastIndexOf(':');
  const battleId = rest.slice(0, separator);
  const score = Number(rest.slice(separator + 1));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await ctx.dominionStore.setRating(battleId, score, interaction.user.id);
    await sendRatingPanel(ctx.client, ctx.config, ctx.dominionStore, ctx.logger);
    await interaction.editReply({ content: `✅ Оценка **${score}** сохранена.` });
  } catch (error) {
    await interaction.editReply({ content: `⚠️ ${error.message ?? 'Не удалось сохранить оценку.'}` });
  }
}

export const DOMINION_IDS = {
  VIEW_CD_PREFIX: DOMINION_VIEW_CD_PREFIX,
  VIEW_OD_PREFIX: DOMINION_VIEW_OD_PREFIX,
  TOP_ID: DOMINION_TOP_ID,
  LEADERS_PREFIX: DOMINION_LEADERS_PREFIX,
  LEADER_PREFIX: DOMINION_LEADER_PREFIX,
  RATE_PREFIX: DOMINION_RATE_PREFIX,
};

export { summarizeBattles };
