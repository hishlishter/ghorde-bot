import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';

export const STATS_SEARCH_PREFIX = 'stats:search:';
export const STATS_SEARCH_MODAL_PREFIX = 'stats:search-modal:';

export function buildStatsSearchComponents(sourceMessageId) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${STATS_SEARCH_PREFIX}${sourceMessageId}`)
        .setLabel('Найти игрока')
        .setEmoji('🔎')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

export function buildStatsSearchModal(sourceMessageId) {
  return new ModalBuilder()
    .setCustomId(`${STATS_SEARCH_MODAL_PREFIX}${sourceMessageId}`)
    .setTitle('Поиск по статистике')
    .addComponents(
      new LabelBuilder()
        .setLabel('Ник игрока')
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId('query')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('Например: Полуночный')
            .setRequired(true)
            .setMaxLength(100),
        ),
    );
}

