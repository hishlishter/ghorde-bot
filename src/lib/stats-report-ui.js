import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';

export const STATS_REPORT_CANDIDATES_PREFIX = 'stats:report:candidates:';
export const STATS_REPORT_TOP_PREFIX = 'stats:report:top:';
export const STATS_REPORT_FIND_PREFIX = 'stats:report:find:';
export const STATS_REPORT_FIND_MODAL_PREFIX = 'stats:report:find-modal:';

export function buildStatsReportComponents(sourceMessageId, { newSystem = false } = {}) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${STATS_REPORT_CANDIDATES_PREFIX}${sourceMessageId}`)
        .setLabel('Кандидаты на Чемпионскую накидку (ЧД)')
        .setEmoji('⚔️')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${STATS_REPORT_TOP_PREFIX}${sourceMessageId}`)
        .setLabel(newSystem ? 'Топ-15 по символам (400+)' : 'Топ-17 по символам/известности')
        .setEmoji('💎')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${STATS_REPORT_FIND_PREFIX}${sourceMessageId}`)
        .setLabel('Найти персонажа')
        .setEmoji('🔎')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

export function buildStatsReportEmbed(report, text) {
  return new EmbedBuilder()
    .setColor(0x3498db)
    .setDescription(text)
    .setFooter({ text: 'Отчёт сформирован из статистики гильдии' });
}

export function buildStatsListEmbed(title, text, color = 0x3498db) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(text.slice(0, 4096));
}

export function buildStatsListEmbeds(title, text, color = 0x3498db) {
  const entries = text.split(/\n(?=\d+\.\s)/);
  const chunks = [];
  let current = '';

  for (const entry of entries) {
    if (current && current.length + entry.length + 1 > 3000) {
      chunks.push(current);
      current = '';
    }
    current = current ? `${current}\n${entry}` : entry;
  }
  if (current) chunks.push(current);

  return chunks.map((chunk, index) =>
    new EmbedBuilder()
      .setColor(color)
      .setTitle(chunks.length > 1 ? `${title} · ${index + 1}/${chunks.length}` : title)
      .setDescription(chunk.slice(0, 4096)),
  );
}

export function buildStatsFindModal(sourceMessageId) {
  return new ModalBuilder()
    .setCustomId(`${STATS_REPORT_FIND_MODAL_PREFIX}${sourceMessageId}`)
    .setTitle('Поиск персонажа')
    .addComponents(
      new LabelBuilder()
        .setLabel('Ник или часть ника')
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId('query')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('Например: Микаса')
            .setRequired(true)
            .setMaxLength(100),
        ),
    );
}
