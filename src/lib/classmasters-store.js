import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;

export const CLASSMASTERS = [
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

export const DEFAULT_CLASSMASTERS = {
  bard: [
    { id: '244732190863261697', name: 'Дора' },
    { id: '302499690430070794', name: 'ЧёрныйРусский' },
    { name: 'Беспощадность' },
  ],
  warrior: [{ name: 'Лэривэйн' }, { name: 'Влатимо' }],
  wizard: [{ id: '1497173444180185199', name: 'Ова' }, { name: 'ИщиОшибки' }],
  demonologist: [{ name: 'Лэйн' }, { name: 'Дизбанд' }],
  priest: [{ name: 'Мордоворот' }, { id: '365942664065056778', name: 'Микаса' }],
  engineer: [
    { id: '302499690430070794', name: 'ЧёрныйРусский' },
    { id: '244732190863261697', name: 'Дора' },
    { name: 'Алёха' },
    { name: 'Беспощадность' },
  ],
  mystic: [{ name: 'ИщиОшибки' }],
  necromancer: [{ id: '1497173444180185199', name: 'Ова' }, { name: 'Некромах' }],
  scout: [{ name: 'Перикк' }, { name: 'Лэривэйн' }],
  templar: [{ name: 'Лестик' }, { name: 'Эмби' }],
  pagan: [{ name: 'Беспощадность' }],
};

const KNOWN_IDS = new Map([
  ['Дора', '244732190863261697'],
  ['ЧёрныйРусский', '302499690430070794'],
  ['Ова', '1497173444180185199'],
  ['Микаса', '365942664065056778'],
]);

function normalizeEntry(entry) {
  if (typeof entry === 'string') {
    const name = entry.trim();
    if (!name) return null;
    const id = KNOWN_IDS.get(name);
    return id ? { id, name } : { name };
  }
  if (!entry || typeof entry !== 'object') return null;
  const name = String(entry.name ?? '').trim();
  const id = typeof entry.id === 'string' && /^\d{17,20}$/.test(entry.id) ? entry.id : null;
  if (!name && !id) return null;
  return id ? { id, name: name || id } : { name };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function replaceFile(source, destination) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(source, destination);
      return;
    } catch (error) {
      const retryable = ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
      if (!retryable || attempt >= 3) throw error;
      await delay(50 * (attempt + 1));
    }
  }
}

function initialState() {
  return {
    version: SCHEMA_VERSION,
    meta: {
      tableChannelId: null,
      tableMessageId: null,
      panelChannelId: null,
      panelMessageId: null,
    },
    classes: structuredClone(DEFAULT_CLASSMASTERS),
  };
}

function clone(value) {
  return structuredClone(value);
}

function normalizeClasses(classes) {
  const normalized = {};
  for (const item of CLASSMASTERS) {
    const entries = classes?.[item.key];
    normalized[item.key] = Array.isArray(entries)
      ? entries.map(normalizeEntry).filter(Boolean)
      : structuredClone(DEFAULT_CLASSMASTERS[item.key]);
  }
  return normalized;
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл классмастеров повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла классмастеров: ${filePath}`);
  }
  state.classes = normalizeClasses(state.classes);
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = {
      tableChannelId: null,
      tableMessageId: null,
      panelChannelId: null,
      panelMessageId: null,
    };
  }
}

export class ClassmastersStore {
  #filePath;
  #state;
  #queue = Promise.resolve();

  constructor(filePath, state) {
    this.#filePath = filePath;
    this.#state = state;
  }

  static async open(filePath) {
    let state;
    try {
      state = JSON.parse(await readFile(filePath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') {
        state = initialState();
      } else if (error instanceof SyntaxError) {
        throw new Error(`Не удалось разобрать JSON классмастеров: ${filePath}`, {
          cause: error,
        });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new ClassmastersStore(filePath, state);
  }

  getMeta() {
    return clone(this.#state.meta);
  }

  getClasses() {
    return clone(this.#state.classes);
  }

  getClass(key) {
    return this.#state.classes[key] ? clone(this.#state.classes[key]) : [];
  }

  async setMeta(meta) {
    return this.#transaction((draft) => {
      draft.meta = { ...draft.meta, ...meta };
      return { result: () => clone(draft.meta) };
    });
  }

  async setClass(key, entries) {
    return this.#transaction((draft) => {
      if (!(key in draft.classes)) {
        throw Object.assign(new Error('Класс не найден'), { code: 'CLASS_NOT_FOUND' });
      }
      draft.classes[key] = entries.map(normalizeEntry).filter(Boolean);
      return { result: () => clone(draft.classes[key]) };
    });
  }

  async flush() {
    await this.#queue.catch(() => {});
  }

  #transaction(work) {
    const run = this.#queue.then(async () => {
      const draft = clone(this.#state);
      const outcome = work(draft);
      await this.#persist(draft);
      this.#state = draft;
      return outcome.result();
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  async #persist(state) {
    await mkdir(path.dirname(this.#filePath), { recursive: true });
    const tempPath = `${this.#filePath}.${process.pid}.${randomUUID()}.tmp`;
    const payload = `${JSON.stringify(state, null, 2)}\n`;
    try {
      await writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
      await replaceFile(tempPath, this.#filePath);
    } finally {
      await rm(tempPath, { force: true }).catch(() => {});
    }
  }
}
