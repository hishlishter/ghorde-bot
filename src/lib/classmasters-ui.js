import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  escapeMarkdown,
} from 'discord.js';
import { CLASSMASTERS } from './classmasters-store.js';
import { classEmoji, classEmojiOption } from './class-emojis.js';

export const CLASSMASTERS_EDIT_BUTTON_ID = 'classmasters:edit';
export const CLASSMASTERS_SELECT_ID = 'classmasters:select';
export const CLASSMASTERS_MODAL_PREFIX = 'classmasters:modal:';

export function classLabel(key) {
  return CLASSMASTERS.find((item) => item.key === key)?.label ?? key;
}

function entryText(entry) {
  if (entry.id) return `<@${entry.id}>`;
  return escapeMarkdown(entry.name);
}

export function buildClassmastersEmbed(classes) {
  const embed = new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle('Классмастера')
    .setFooter({ text: 'Нажмите на ник, чтобы написать классмастеру' });

  for (const item of CLASSMASTERS) {
    const entries = classes[item.key] ?? [];
    const value =
      entries.length > 0 ? entries.map(entryText).join(', ') : '—';
    embed.addFields({
      name: `${classEmoji(item.key)} ${item.label}`.trim(),
      value: value.slice(0, 1024),
      inline: false,
    });
  }

  return embed;
}

export function buildClassmastersPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle('Классмастера')
    .setDescription(
      'Нажмите кнопку, выберите класс и отметьте классмастеров из списка участников сервера.',
    )
    .setFooter({ text: 'Изменения сразу публикуются в канале «классмастера»' });
}

export function buildClassmastersPanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(CLASSMASTERS_EDIT_BUTTON_ID)
        .setLabel('Редактировать классмастеров')
        .setEmoji('📜')
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function buildClassmastersClassSelect() {
  return [
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(CLASSMASTERS_SELECT_ID)
        .setPlaceholder('Выберите класс')
        .addOptions(
          CLASSMASTERS.map((item) => ({
            label: item.label,
            value: item.key,
            emoji: classEmojiOption(item.key),
          })),
        ),
    ),
  ];
}

export function buildClassmastersEditModal(key, entries) {
  const select = new UserSelectMenuBuilder()
    .setCustomId('masters')
    .setPlaceholder('Выберите классмастеров')
    .setMinValues(0)
    .setMaxValues(25)
    .setRequired(false);

  const ids = entries.map((entry) => entry.id).filter(Boolean);
  if (ids.length > 0) select.setDefaultUsers(...ids);

  return new ModalBuilder()
    .setCustomId(`${CLASSMASTERS_MODAL_PREFIX}${key}`)
    .setTitle(`Классмастера: ${classLabel(key)}`)
    .addComponents(
      new LabelBuilder()
        .setLabel('Классмастера')
        .setDescription('Выберите участников сервера. Чтобы очистить список, снимите всех.')
        .setUserSelectMenuComponent(select),
    );
}
