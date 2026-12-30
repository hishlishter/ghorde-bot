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

export const DISMISSED_ADD_BUTTON_ID = 'dismissed:add';
export const DISMISSED_SEARCH_BUTTON_ID = 'dismissed:search';
export const DISMISSED_ADD_MODAL_ID = 'dismissed:add-modal';
export const DISMISSED_SEARCH_MODAL_ID = 'dismissed:search-modal';
export const DISMISSED_PAGE_PREFIX = 'dismissed:page:';
export const DISMISSED_PAGE_SIZE = 8;

function truncate(value, max) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

function isBlankComment(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return !text || ['-', '—', '–', 'нет', 'нету', '.'].includes(text);
}

export function formatDismissedDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatBalance(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '—';
  const number = Number(raw.replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(number)) return raw;
  return number.toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
}

function buildDismissedRecordBlock(record, index) {
  const lines = [
    `**${index}. ${truncate(record.nick || 'Без ника', 100)}** — ${truncate(record.reason || 'причина не указана', 120)}`,
    `> 💰 ${truncate(formatBalance(record.balance), 40)}  ·  ⚠️ Предупреждал: ${record.warned ? 'да' : 'нет'}  ·  📅 ${formatDismissedDate(record.dismissedAt)}`,
  ];
  if (!isBlankComment(record.comment)) {
    lines.push(`> 💬 ${truncate(String(record.comment).trim(), 150)}`);
  }
  return lines.join('\n');
}

export function buildDismissedListEmbed(records, page = 0) {
  const totalPages = dismissedPageCount(records);
  const safePage = Math.min(Math.max(page, 0), totalPages - 1);
  const start = safePage * DISMISSED_PAGE_SIZE;
  const slice = records.slice(start, start + DISMISSED_PAGE_SIZE);

  const header = `**Всего:** ${records.length}  ·  **Страница:** ${safePage + 1} из ${totalPages}`;
  const blocks = slice.map((record, index) => buildDismissedRecordBlock(record, start + index + 1));
  const description =
    blocks.length === 0
      ? `${header}\n\nПока в списке никого нет.`
      : `${header}\n\n${blocks.join('\n\n')}`;

  return new EmbedBuilder()
    .setColor(0xb8956a)
    .setTitle('🗂️ Отчисленные игроки')
    .setDescription(truncate(description, 4096));
}

export function dismissedPageCount(records) {
  return Math.max(1, Math.ceil(records.length / DISMISSED_PAGE_SIZE));
}

export function buildDismissedListComponents(page, totalPages) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${DISMISSED_PAGE_PREFIX}${Math.max(0, page - 1)}:prev`)
        .setLabel('Назад')
        .setEmoji('◀')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page <= 0),
      new ButtonBuilder()
        .setCustomId(`${DISMISSED_PAGE_PREFIX}${Math.min(totalPages - 1, page + 1)}:next`)
        .setLabel('Вперёд')
        .setEmoji('▶')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page >= totalPages - 1),
    ),
  ];
}

export function buildDismissedPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0xb8956a)
    .setTitle('Отчисленные игроки')
    .setDescription(
      [
        '**Добавить** — внести нового отчисленного.',
        '**Найти** — поиск по нику без учёта регистра.',
        'Дата отчисления ставится автоматически.',
      ].join('\n'),
    );
}

export function buildDismissedPanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(DISMISSED_ADD_BUTTON_ID)
        .setLabel('Добавить отчисленного')
        .setEmoji('➕')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(DISMISSED_SEARCH_BUTTON_ID)
        .setLabel('Найти игрока')
        .setEmoji('🔎')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function textInput(customId, label, { style = TextInputStyle.Short, placeholder = '', required = true } = {}) {
  return new LabelBuilder().setLabel(label).setTextInputComponent(
    new TextInputBuilder()
      .setCustomId(customId)
      .setStyle(style)
      .setPlaceholder(placeholder)
      .setRequired(required)
      .setMaxLength(500),
  );
}

export function buildDismissedAddModal() {
  return new ModalBuilder()
    .setCustomId(DISMISSED_ADD_MODAL_ID)
    .setTitle('Добавить отчисленного')
    .addComponents(
      textInput('nick', 'Ник', { placeholder: 'Игровой ник' }),
      textInput('reason', 'Причина', { placeholder: 'Слак, не приходил, нарушение...' }),
      textInput('warned', 'Предупреждал об отсутствии', {
        placeholder: 'Да или нет',
      }),
      textInput('balance', 'Баланс в казне', {
        placeholder: 'Например: -800000',
      }),
      textInput('comment', 'Комментарий', {
        style: TextInputStyle.Paragraph,
        placeholder: 'Дополнительная информация',
        required: false,
      }),
    );
}

export function buildDismissedSearchModal() {
  return new ModalBuilder()
    .setCustomId(DISMISSED_SEARCH_MODAL_ID)
    .setTitle('Поиск отчисленного')
    .addComponents(
      new LabelBuilder()
        .setLabel('Ник или часть ника')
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

export function buildDismissedSearchEmbed(query, records) {
  const embed = new EmbedBuilder()
    .setColor(0xb8956a)
    .setTitle(`🔎 Поиск: ${truncate(query, 200)}`);

  if (records.length === 0) {
    return embed.setDescription('Ничего не найдено.');
  }

  const shown = records.slice(0, 10);
  const header = `**Найдено:** ${records.length}`;
  const blocks = shown.map((record, index) => buildDismissedRecordBlock(record, index + 1));
  embed.setDescription(truncate(`${header}\n\n${blocks.join('\n\n')}`, 4096));
  if (records.length > 10) {
    embed.setFooter({ text: `Показано 10 из ${records.length}` });
  }
  return embed;
}

export function parseWarned(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  return ['да', 'yes', 'true', '1', '+'].includes(normalized);
}
