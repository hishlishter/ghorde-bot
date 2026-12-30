import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  CheckboxBuilder,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  RadioGroupBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
} from 'discord.js';
import { classEmoji, classEmojiOption } from './class-emojis.js';
import {
  RCHD_ASPECTS,
  aspectEmojiOption,
  aspectLabel,
  aspectText,
} from './aspect-emojis.js';

export const RCHD_SIGNUP_BUTTON_ID = 'rchd:signup';
export const RCHD_SIGNUP_MODAL_ID = 'rchd:signup-modal';
export const RCHD_TAKE_MODAL_PREFIX = 'rchd:take-modal:';

const DECISION_LABELS = {
  honor: 'За честью',
  full: 'Фулл честь',
};

export const RCHD_SIGNUP_CLASSES = [
  { key: 'bard', label: 'Бард' },
  { key: 'warrior', label: 'Воин' },
  { key: 'wizard', label: 'Волшебник' },
  { key: 'demonologist', label: 'Демонолог' },
  { key: 'priest', label: 'Жрец' },
  { key: 'engineer', label: 'Инженер' },
  { key: 'mystic', label: 'Мистик' },
  { key: 'necromancer', label: 'Некромант' },
  { key: 'scout', label: 'Разведчик' },
  { key: 'templar', label: 'Храмовник' },
  { key: 'pagan', label: 'Язычник' },
];

export function rchdSignupClassLabel(key) {
  return RCHD_SIGNUP_CLASSES.find((item) => item.key === key)?.label ?? '—';
}

export function buildRchdPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle('Запись на РЧД')
    .setDescription(
      [
        'Нажмите кнопку ниже и укажите ник, класс, аспект и количество чести.',
        'Заявка уйдёт офицерам. Решение придёт вам в личные сообщения.',
        'Запись открыта с воскресенья 22:00 до среды 15:00 МСК.',
      ].join('\n'),
    )
    .setFooter({ text: 'РЧД • заявка рассматривается офицерами' });
}

export function buildRchdPanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(RCHD_SIGNUP_BUTTON_ID)
        .setLabel('Записаться на РЧД')
        .setEmoji('⚔️')
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function buildRchdSignupModal() {
  const nick = new TextInputBuilder()
    .setCustomId('nick')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Ник в игре')
    .setMinLength(1)
    .setMaxLength(32)
    .setRequired(true);

  const honor = new TextInputBuilder()
    .setCustomId('honor')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Например: 5000')
    .setMinLength(1)
    .setMaxLength(20)
    .setRequired(true);

  const characterClass = new StringSelectMenuBuilder()
    .setCustomId('characterClass')
    .setPlaceholder('Выберите класс')
    .setMinValues(1)
    .setMaxValues(1)
    .setRequired(true)
    .addOptions(
      RCHD_SIGNUP_CLASSES.map((item) => ({
        label: item.label,
        value: item.key,
        emoji: classEmojiOption(item.key),
      })),
    );

  const aspect = new StringSelectMenuBuilder()
    .setCustomId('aspect')
    .setPlaceholder('Выберите аспект')
    .setMinValues(1)
    .setMaxValues(1)
    .setRequired(true)
    .addOptions(
      RCHD_ASPECTS.map((item) => ({
        label: item.label,
        value: item.key,
        emoji: aspectEmojiOption(item.key),
      })),
    );

  const canTransferClass = new CheckboxBuilder()
    .setCustomId('canTransferClass')
    .setDefault(false);

  return new ModalBuilder()
    .setCustomId(RCHD_SIGNUP_MODAL_ID)
    .setTitle('Запись на РЧД')
    .addComponents(
      new LabelBuilder()
        .setLabel('Ник')
        .setTextInputComponent(nick),
      new LabelBuilder()
        .setLabel('Кол-во чести')
        .setTextInputComponent(honor),
      new LabelBuilder()
        .setLabel('Класс')
        .setStringSelectMenuComponent(characterClass),
      new LabelBuilder()
        .setLabel('Аспект')
        .setStringSelectMenuComponent(aspect),
      new LabelBuilder()
        .setLabel('Возможность перелить класс')
        .setDescription('Да — если можете перелить класс, нет — если нет')
        .setCheckboxComponent(canTransferClass),
    );
}

export function buildRchdTakeModal(application) {
  const group = new RadioGroupBuilder()
    .setCustomId('format')
    .setRequired(true)
    .setOptions(
      { label: 'За честью', value: 'honor', description: 'Играем за честь' },
      { label: 'Фулл честь', value: 'full', description: 'Полная честь' },
    );

  const label = new LabelBuilder()
    .setLabel('Вариант участия')
    .setDescription(
      `Заявка: ${application.nick}, ${rchdSignupClassLabel(application.characterClass)}, ${
        aspectLabel(application.aspect) ?? 'аспект не указан'
      }, ${application.honor} чести`,
    )
    .setRadioGroupComponent(group);

  return new ModalBuilder()
    .setCustomId(`${RCHD_TAKE_MODAL_PREFIX}${application.id}`)
    .setTitle('Взять на РЧД')
    .addComponents(label);
}

export function decisionLabel(decision) {
  return DECISION_LABELS[decision] ?? null;
}

export function buildRchdAdminEmbed(application) {
  const status =
    application.status === 'pending'
      ? '🟡 Ожидает решения'
      : application.status === 'accepted'
        ? '🟢 Взят на РЧД'
        : '🔴 Отказано';

  const embed = new EmbedBuilder()
    .setColor(
      application.status === 'pending'
        ? 0xf1c40f
        : application.status === 'accepted'
          ? 0x57f287
          : 0xed4245,
    )
    .setTitle(`Заявка на РЧД — ${escapeMarkdown(application.nick)}`)
    .addFields(
      { name: 'Ник', value: escapeMarkdown(application.nick), inline: true },
      { name: 'Кол-во чести', value: `${application.honor.toLocaleString('ru-RU')}`, inline: true },
      { name: 'Класс', value: `${classEmoji(application.characterClass)} ${rchdSignupClassLabel(application.characterClass)}`.trim(), inline: true },
      { name: 'Аспект', value: aspectText(application.aspect, '—'), inline: true },
      {
        name: 'Может перелить класс',
        value: application.canTransferClass ? 'Да' : 'Нет',
        inline: true,
      },
      { name: 'Заявитель', value: `<@${application.userId}>`, inline: false },
      { name: 'Статус', value: status, inline: true },
    )
    .setTimestamp(new Date(application.decidedAt ?? application.createdAt))
    .setFooter({ text: `ID: ${application.id}` });

  if (application.status === 'accepted') {
    embed.addFields({
      name: 'Формат',
      value: decisionLabel(application.decision) ?? '—',
      inline: true,
    });
  }
  if (application.status !== 'pending' && application.decidedByName) {
    embed.addFields({
      name: 'Решение принял',
      value: escapeMarkdown(application.decidedByName),
      inline: true,
    });
  }

  return embed;
}

export function buildRchdAdminComponents(application) {
  const pending = application.status === 'pending';
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`rchd:take:${application.id}`)
        .setLabel('Взять на РЧД')
        .setStyle(ButtonStyle.Success)
        .setDisabled(!pending),
      new ButtonBuilder()
        .setCustomId(`rchd:reject:${application.id}`)
        .setLabel('Отказать')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(!pending),
    ),
  ];
}

export function buildRchdDecisionDm(application) {
  if (application.status === 'accepted') {
    const lines = [
      '✅ Вы взяты на РЧД.',
      `Формат: **${decisionLabel(application.decision) ?? '—'}**.`,
      `Ник: ${application.nick}.`,
    ];
    if (application.characterClass) {
      const aspect = aspectText(application.aspect);
      lines.push(
        aspect
          ? `Класс: **${rchdSignupClassLabel(application.characterClass)}**, аспект: ${aspect}.`
          : `Класс: **${rchdSignupClassLabel(application.characterClass)}**.`,
      );
    }
    return lines.join('\n');
  }
  return [
    '❌ В записи на РЧД отказано.',
    `Ваша заявка: ${application.nick}, ${application.honor.toLocaleString('ru-RU')} чести.`,
  ].join('\n');
}
