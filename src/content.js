/**
 * Тексты, теги и шаги анкеты.
 * Discord разрешает не больше 5 полей в одном модальном окне,
 * поэтому анкета разбита на несколько шагов.
 */

export const COLORS = {
  brand: 0x5865f2,
  open: 0xf1c40f,
  accepted: 0x57f287,
  rejected: 0xed4245,
  closed: 0x95a5a6,
  info: 0x3498db,
  section: 0x2b2d31,
};

export const STATUS_LABELS = {
  open: '🟡 На рассмотрении',
  accepted: '🟢 Принята',
  rejected: '🔴 Отклонена',
};

export const TAGS = {
  open: 'Новая заявка',
  accepted: 'Принят',
  rejected: 'Отказано',
};

export const CONTROL_TITLE = 'Голосование по заявке';
export const CONTROL_TEXT =
  'Заявка создана. Участники могут проголосовать «За» или «Против». Окончательное решение принимает администратор.';

export const PANEL_TITLE = 'Подать заявку';
export const PANEL_BUTTON_LABEL = 'Заполнить заявку';
export const PANEL_TEXT =
  'Нажмите кнопку ниже, чтобы заполнить анкету. Это 4 коротких шага: персонаж, детали, гильдия и подтверждение. На третьем шаге понадобится скриншот выбора персонажей.';

export const MODAL_ID_PREFIX = 'application:modal:';
export const OPEN_BUTTON_ID = 'application:open';
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_SCREENSHOT_BYTES = Math.floor(9.5 * 1024 * 1024);
export const MAX_SCREENSHOT_LABEL = '9,5 МБ';

// Увеличивайте при изменении состава/порядка полей:
// старые черновики будут автоматически сброшены.
export const FORM_VERSION = 3;

export const APPLICATION_STEPS = [
  {
    key: 'character-main',
    title: 'Шаг 1/4 • Персонаж',
    fields: [
      { key: 'characterName', type: 'text', label: 'Ник', description: 'Основной персонаж', style: 'short', placeholder: 'Ник в игре', maxLength: 32 },
      { key: 'characterClass', type: 'text', label: 'Класс', style: 'short', placeholder: 'Например: жрец', maxLength: 50 },
      { key: 'characterLevel', type: 'text', label: 'Уровень', style: 'short', placeholder: 'Например: 100', maxLength: 10 },
      { key: 'name', type: 'text', label: 'Имя', description: 'Как к вам обращаться', style: 'short', placeholder: 'Например: Алексей', maxLength: 50 },
      { key: 'age', type: 'text', label: 'Возраст', description: 'Полных лет', style: 'short', placeholder: 'Например: 24', maxLength: 3 },
    ],
  },
  {
    key: 'character-details',
    title: 'Шаг 2/4 • Персонаж',
    fields: [
      { key: 'city', type: 'text', label: 'Город', style: 'short', placeholder: 'Например: Москва', maxLength: 80 },
      { key: 'previousNicks', type: 'text', label: 'Прежние ники на сервере НС', style: 'paragraph', placeholder: 'Перечислите через запятую; если не было — напишите «нет»', maxLength: 200 },
      { key: 'artifactLevel', type: 'text', label: 'Уровень артефакта «Наследие Богов»', style: 'short', placeholder: 'Например: 12', maxLength: 50 },
      { key: 'pve', type: 'text', label: 'Умения и вехи PvE', description: 'Ссылка на калькулятор', style: 'short', placeholder: 'https://...', maxLength: 300 },
      { key: 'pvp', type: 'text', label: 'Умения и вехи PvP', description: 'Ссылка на калькулятор', style: 'short', placeholder: 'https://...', maxLength: 300 },
    ],
  },
  {
    key: 'guild',
    title: 'Шаг 3/4 • Гильдия',
    fields: [
      { key: 'previousGuild', type: 'text', label: 'Прежняя гильдия', style: 'short', placeholder: 'Название или «не было»', maxLength: 100 },
      { key: 'leaveReason', type: 'text', label: 'Почему ушли', style: 'paragraph', placeholder: 'Коротко о причине', maxLength: 300 },
      { key: 'joinReason', type: 'text', label: 'Почему хотите к нам', style: 'paragraph', placeholder: 'Что вам интересно и что можете предложить', maxLength: 300 },
      { key: 'comments', type: 'text', label: 'Комментарии', style: 'paragraph', placeholder: 'Всё, что хотите добавить', maxLength: 500 },
      { key: 'screenshot', type: 'file', label: 'Скриншот выбора персонажей', description: 'Должны быть видны все персонажи и ники перерождения', minValues: 1, maxValues: 1, fileTypes: ['image'] },
    ],
  },
  {
    key: 'confirm',
    title: 'Шаг 4/4 • Завершение',
    fields: [
      { key: 'consent', type: 'checkbox', label: 'Согласие с правилами', description: 'Я ознакомлен(а) с требованиями и согласен(на) с правилами гильдии' },
    ],
  },
];

export const ALL_FIELDS = APPLICATION_STEPS.flatMap((step) => step.fields);
export const TEXT_FIELDS = ALL_FIELDS.filter((field) => field.type === 'text');
export const FIELD_BY_KEY = new Map(ALL_FIELDS.map((field) => [field.key, field]));

const SECTION_DEFINITIONS = [
  { title: 'О себе', keys: ['name', 'age', 'city'] },
  {
    title: 'Персонаж',
    keys: [
      'characterName',
      'characterClass',
      'characterLevel',
      'previousNicks',
      'artifactLevel',
      'pve',
      'pvp',
    ],
  },
  {
    title: 'Гильдия и комментарии',
    keys: ['previousGuild', 'leaveReason', 'joinReason', 'comments'],
  },
];

export const APPLICATION_SECTIONS = SECTION_DEFINITIONS.map((section) => ({
  ...section,
  fields: section.keys.map((key) => FIELD_BY_KEY.get(key)).filter(Boolean),
}));
