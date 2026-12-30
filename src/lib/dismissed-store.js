import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;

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
      listChannelId: null,
      listMessageId: null,
      panelChannelId: null,
      panelMessageId: null,
    },
    records: [],
  };
}

function clone(value) {
  return structuredClone(value);
}

function normalizeText(value) {
  return String(value ?? '').trim();
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл отчисленных повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла отчисленных: ${filePath}`);
  }
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = {
      listChannelId: null,
      listMessageId: null,
      panelChannelId: null,
      panelMessageId: null,
    };
  }
  if (!('listChannelId' in state.meta)) state.meta.listChannelId = null;
  if (!('listMessageId' in state.meta)) state.meta.listMessageId = null;
  if (!('panelChannelId' in state.meta)) state.meta.panelChannelId = null;
  if (!('panelMessageId' in state.meta)) state.meta.panelMessageId = null;
  if (!Array.isArray(state.records)) state.records = [];
}

export class DismissedStore {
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
        throw new Error(`Не удалось разобрать JSON отчисленных: ${filePath}`, {
          cause: error,
        });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new DismissedStore(filePath, state);
  }

  getMeta() {
    return clone(this.#state.meta);
  }

  list() {
    return clone(this.#state.records).sort(
      (a, b) => Date.parse(b.dismissedAt) - Date.parse(a.dismissedAt),
    );
  }

  search(query) {
    const needle = normalizeText(query).toLocaleLowerCase('ru-RU');
    if (!needle) return [];
    return this.list().filter((record) =>
      record.nick.toLocaleLowerCase('ru-RU').includes(needle),
    );
  }

  async add(input) {
    return this.#transaction((draft) => {
      const record = {
        id: randomUUID(),
        nick: normalizeText(input.nick),
        reason: normalizeText(input.reason),
        warned: Boolean(input.warned),
        balance: normalizeText(input.balance),
        comment: normalizeText(input.comment),
        dismissedAt: new Date().toISOString(),
      };
      draft.records.push(record);
      return { result: () => clone(record) };
    });
  }

  async setMeta(meta) {
    return this.#transaction((draft) => {
      draft.meta = { ...draft.meta, ...meta };
      return { result: () => clone(draft.meta) };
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
