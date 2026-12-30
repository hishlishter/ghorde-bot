import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  escapeMarkdown,
} from 'discord.js';
import { classEmoji, classEmojiOption } from './class-emojis.js';
import {
  RCHD_ASPECTS,
  aspectEmoji,
  aspectEmojiOption,
  aspectLabel,
  aspectText,
  isRchdAspect,
} from './aspect-emojis.js';

export const RCHD_ROSTER_OPEN_PREFIX = 'rchd-roster:open:';
export const RCHD_ROSTER_EDIT_PREFIX = 'rchd-roster:edit:';
export const RCHD_ROSTER_OPPONENT_PREFIX = 'rchd-roster:opponent:';
export const RCHD_ROSTER_OPPONENT_MODAL_PREFIX = 'rchd-roster:opponent-modal:';
export const RCHD_ROSTER_CLASS_PREFIX = 'rchd-roster:class:';
export const RCHD_ROSTER_ASPECT_PREFIX = 'rchd-roster:aspect:';
export const RCHD_ROSTER_REMOVE_PREFIX = 'rchd-roster:remove:';
export const RCHD_ROSTER_USERS_PREFIX = 'rchd-roster:users:';
export const RCHD_ROSTER_ADD_PREFIX = 'rchd-roster:add:';
export const RCHD_ROSTER_PUBLISH_PREFIX = 'rchd-roster:publish:';
export const RCHD_ROSTER_CANCEL_PREFIX = 'rchd-roster:cancel:';
export const RCHD_ROSTER_CLASSIFY_PREFIX = 'rchd-roster:classify:';

export const RCHD_CLASSES = [
  { key: 'bard', label: 'Барды' },
  { key: 'barbarian', label: 'Варвары' },
  { key: 'wizard', label: 'Волшебники' },
  { key: 'demoni', label: 'Демонизи' },
  { key: 'priest', label: 'Жрецы' },
  { key: 'engineer', label: 'Инженегры' },
  { key: 'mystic', label: 'Мистики' },
  { key: 'necromancer', label: 'Негроманты' },
  { key: 'scout', label: 'Разведчики' },
  { key: 'templar', label: 'Храмовники' },
  { key: 'pagan', label: 'Язычники' },
];

export function classLabel(key) {
  return RCHD_CLASSES.find((item) => item.key === key)?.label ?? 'Без класса';
}

export function nextRchdDate(now = new Date()) {
  const msk = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  let days = (3 - msk.getUTCDay() + 7) % 7;
  if (days === 0) days = 7;
  const date = new Date(
    Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate() + days, 12),
  );
  return date.toLocaleDateString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function buildOpponentModal(draft) {
  return new ModalBuilder()
    .setCustomId(`${RCHD_ROSTER_OPPONENT_MODAL_PREFIX}${draft.id}`)
    .setTitle('Гильдия соперника')
    .addComponents(
      new LabelBuilder()
        .setLabel('Название гильдии соперника')
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId('opponent')
            .setStyle(TextInputStyle.Short)
            .setValue(draft.opponent ?? '')
            .setPlaceholder('Например: Паритет')
            .setMaxLength(80)
            .setRequired(true),
        ),
    );
}

export function buildRosterPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle('Списки РЧД')
    .setDescription(
      [
        'Выберите тип рейда и соберите состав из 12 человек.',
        'Сначала показываются заявки «За честью», затем «Фулл честь».',
        'Для каждого игрока выберите класс и аспект, затем нажмите «Добавить в класс».',
        'Можно добирать участников вручную и указывать им класс и аспект.',
        'В среду в 22:00 списки закрываются; изменения — только в новых списках на следующую неделю.',
      ].join('\n'),
    )
    .setFooter({ text: 'Списки публикуются в канале «списки-рчд»' });
}

export function buildRosterPanelComponents(rosters = {}) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_OPEN_PREFIX}attack`)
        .setLabel('Рейд АТАКА')
        .setEmoji('⚔️')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_OPEN_PREFIX}defense`)
        .setLabel('Рейд ЗАЩИТА')
        .setEmoji('🛡️')
        .setStyle(ButtonStyle.Primary),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_EDIT_PREFIX}attack`)
        .setLabel('Редактировать АТАКУ')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!rosters.attack || Boolean(rosters.attack.lockedAt)),
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_EDIT_PREFIX}defense`)
        .setLabel('Редактировать ЗАЩИТУ')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!rosters.defense || Boolean(rosters.defense.lockedAt)),
    ),
  ];
}

function raidLabel(type) {
  return type === 'attack' ? 'АТАКА' : 'ЗАЩИТА';
}

function applicationClassText(key) {
  const alias = { warrior: 'barbarian', demonologist: 'demoni' }[key] ?? key;
  const item = RCHD_CLASSES.find((entry) => entry.key === alias);
  return item ? `${classEmoji(item.key)} ${item.label}` : 'Без класса';
}

function rosterPlayerText(id, aspect) {
  const emoji = aspectEmoji(aspect);
  return emoji ? `<@${id}> ${emoji}` : `<@${id}>`;
}

function mentionList(applications) {
  if (applications.length === 0) return 'Нет заявок.';
  return applications
    .map((item) => {
      const aspect = isRchdAspect(item.aspect) ? `, ${aspectText(item.aspect)}` : '';
      return `<@${item.userId}> — ${applicationClassText(item.characterClass)}${aspect} (${
        item.canTransferClass ? 'ДА' : 'НЕТ'
      })`;
    })
    .join('\n');
}

function compositionText(draft) {
  const lines = [];
  for (const item of RCHD_CLASSES) {
    const ids = draft.classes[item.key] ?? [];
    if (ids.length === 0) continue;
    lines.push(
      `${classEmoji(item.key)} **${item.label}:** ${ids
        .map((id) => rosterPlayerText(id, draft.aspects?.[id]))
        .join(', ')}`,
    );
  }
  if (lines.length === 0) lines.push('Пока никого не выбрано.');
  return lines.join('\n');
}

function classificationText(item) {
  const aspect = isRchdAspect(item.aspect) ? `, ${aspectText(item.aspect)}` : '';
  return `⚠️ Не подавал заявку: <@${item.userId}> — куда записать? (${classLabel(item.classKey)}${aspect})`;
}

export function rosterMissingAspectIds(roster) {
  return rosterUserIds(roster).filter((id) => !isRchdAspect(roster.aspects?.[id]));
}

export function buildBuilderEmbed(draft, applications) {
  const honor = applications.filter((item) => item.decision === 'honor');
  const full = applications.filter((item) => item.decision === 'full');
  const total = Object.values(draft.classes).reduce((sum, ids) => sum + ids.length, 0);
  const missingAspects = rosterMissingAspectIds(draft);
  const queueItem = draft.classificationQueue?.[0];
  const pendingAspect = isRchdAspect(draft.pendingAspect)
    ? `Аспект: ${aspectEmoji(draft.pendingAspect)} **${aspectLabel(draft.pendingAspect)}**`
    : 'Аспект не выбран.';

  return new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle(`Сбор РЧД: ${raidLabel(draft.type)}`)
    .setDescription(
      [
        `Выбрано: **${total}/12**`,
        draft.opponent
          ? `Соперник: **${escapeMarkdown(draft.opponent)}**`
          : 'Соперник не указан.',
        draft.pendingClass
          ? `Класс: **${classLabel(draft.pendingClass)}**`
          : 'Класс не выбран.',
        pendingAspect,
        draft.pendingUsers.length
          ? `Выбраны игроки: ${draft.pendingUsers.map((id) => `<@${id}>`).join(', ')}`
          : 'Игроки не выбраны.',
        missingAspects.length
          ? `⚠️ Без аспекта: ${missingAspects.map((id) => `<@${id}>`).join(', ')}`
          : '',
        queueItem ? classificationText(queueItem) : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .addFields(
      { name: 'Записанные ЗА ЧЕСТЬЮ', value: mentionList(honor).slice(0, 1024), inline: false },
      { name: 'Записанные С ПОЛНОЙ ЧЕСТЬЮ', value: mentionList(full).slice(0, 1024), inline: false },
      { name: 'Текущий состав', value: compositionText(draft).slice(0, 1024), inline: false },
    );
}

export function buildBuilderComponents(draft) {
  const total = Object.values(draft.classes).reduce((sum, ids) => sum + ids.length, 0);
  const currentIdSet = new Set(rosterUserIds(draft));
  const selectedMembers = draft.pendingUsers.filter((id) => currentIdSet.has(id));
  const missingAspects = rosterMissingAspectIds(draft);

  const classSelect = new StringSelectMenuBuilder()
    .setCustomId(`${RCHD_ROSTER_CLASS_PREFIX}${draft.id}`)
    .setPlaceholder('Выберите класс')
    .addOptions(
      RCHD_CLASSES.map((item) => ({
        label: item.label,
        value: item.key,
        emoji: classEmojiOption(item.key),
        default: draft.pendingClass === item.key,
      })),
    );

  const aspectSelect = new StringSelectMenuBuilder()
    .setCustomId(`${RCHD_ROSTER_ASPECT_PREFIX}${draft.id}`)
    .setPlaceholder('Выберите аспект')
    .addOptions(
      RCHD_ASPECTS.map((item) => ({
        label: item.label,
        value: item.key,
        emoji: aspectEmojiOption(item.key),
        default: draft.pendingAspect === item.key,
      })),
    );

  const userSelect = new UserSelectMenuBuilder()
    .setCustomId(`${RCHD_ROSTER_USERS_PREFIX}${draft.id}`)
    .setPlaceholder('Выберите игроков')
    .setMinValues(1)
    .setMaxValues(12);

  const rows = [
    new ActionRowBuilder().addComponents(classSelect),
    new ActionRowBuilder().addComponents(aspectSelect),
    new ActionRowBuilder().addComponents(userSelect),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_OPPONENT_PREFIX}${draft.id}`)
        .setLabel('Соперник')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_ADD_PREFIX}${draft.id}`)
        .setLabel('Добавить в класс')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(
          !draft.pendingClass ||
            !isRchdAspect(draft.pendingAspect) ||
            draft.pendingUsers.length === 0,
        ),
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_REMOVE_PREFIX}${draft.id}`)
        .setLabel('Удалить из состава')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(selectedMembers.length === 0),
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_PUBLISH_PREFIX}${draft.id}`)
        .setLabel('Опубликовать')
        .setStyle(ButtonStyle.Success)
        .setDisabled(total !== 12 || !draft.opponent || missingAspects.length > 0),
      new ButtonBuilder()
        .setCustomId(`${RCHD_ROSTER_CANCEL_PREFIX}${draft.id}`)
        .setLabel('Отмена')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];

  if (draft.classificationQueue?.length) {
    const item = draft.classificationQueue[0];
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${RCHD_ROSTER_CLASSIFY_PREFIX}${draft.id}:${item.userId}:${item.classKey}:honor`)
          .setLabel('За честью')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`${RCHD_ROSTER_CLASSIFY_PREFIX}${draft.id}:${item.userId}:${item.classKey}:full`)
          .setLabel('Фулл честь')
          .setStyle(ButtonStyle.Primary),
      ),
    );
  }

  return rows;
}

export function buildRosterEmbed(roster) {
  const lines = [];
  for (const item of RCHD_CLASSES) {
    const ids = roster.classes[item.key] ?? [];
    if (ids.length === 0) continue;
    lines.push(
      `${classEmoji(item.key)} **${item.label}:**\n${ids
        .map((id) => rosterPlayerText(id, roster.aspects?.[id]))
        .join(', ')}`,
    );
  }

  const date = roster.raidDate ?? nextRchdDate();
  const embed = new EmbedBuilder()
    .setColor(roster.type === 'attack' ? 0xed4245 : 0x3498db)
    .setTitle(`Список РЧД (${raidLabel(roster.type)}) ${date}`)
    .setDescription(lines.join('\n\n') || 'Состав пуст.')
    .setFooter({ text: 'РЧД • состав 12 человек' });

  if (roster.opponent) {
    embed.setAuthor({ name: roster.opponent.toUpperCase() });
  }

  return embed;
}

export function rosterUserIds(roster) {
  return RCHD_CLASSES.flatMap((item) => roster.classes[item.key] ?? []);
}
