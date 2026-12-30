import { EmbedBuilder, MessageFlags } from 'discord.js';
import { readTextAttachment } from '../lib/attachments.js';
import { findStatsRows, tablesToText } from '../lib/stats.js';
import {
  STATS_SEARCH_MODAL_PREFIX,
  buildStatsSearchModal,
} from '../lib/stats-search-ui.js';

export async function handleStatsSearchButton(interaction, ctx) {
  if (!ctx.config.statsSourceChannelId) return;
  const sourceMessageId = interaction.customId.slice('stats:search:'.length);
  if (!sourceMessageId) {
    await interaction.reply({
      content: '⚠️ Не удалось определить сообщение со статистикой.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  await interaction.showModal(buildStatsSearchModal(sourceMessageId));
}

export async function handleStatsSearchModal(interaction, ctx) {
  const { config, client, logger } = ctx;
  const sourceMessageId = interaction.customId.slice(STATS_SEARCH_MODAL_PREFIX.length);
  const query = interaction.fields.getTextInputValue('query').trim();

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!query) {
    await interaction.editReply({ content: '⚠️ Укажите ник для поиска.' });
    return;
  }

  try {
    const channel = await client.channels.fetch(config.statsSourceChannelId);
    const message = await channel.messages.fetch(sourceMessageId).catch(() => null);
    if (!message) {
      await interaction.editReply({
        content: '⚠️ Сообщение со статистикой уже недоступно. Попробуйте более свежую статистику.',
      });
      return;
    }

    const attachmentText = await readTextAttachment(message, logger);
    const content = attachmentText ?? message.content;
    const found = findStatsRows(content, query);
    if (!found.html) {
      await interaction.editReply({
        content: `По запросу **${query}** ничего не найдено.`,
      });
      return;
    }

    const embeds = tablesToText([found.html]).map((chunk) =>
      new EmbedBuilder().setColor(0x3498db).setTitle('🔎 Поиск по статистике').setDescription(chunk),
    );
    if (embeds.length === 0) {
      await interaction.editReply({
        content: `По запросу **${query}** ничего не найдено.`,
      });
      return;
    }
    await interaction.editReply({
      content: `🔎 Найдено совпадений: **${found.count}**`,
      embeds,
    });
  } catch (error) {
    logger.error({ err: error, sourceMessageId, query }, 'Не удалось выполнить поиск по статистике');
    await interaction.editReply({ content: '⚠️ Не удалось выполнить поиск.' });
  }
}
