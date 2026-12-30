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
    meta: { panelChannelId: null, panelMessageId: null },
    rosters: { attack: null, defense: null },
  };
}

function clone(value) {
  return structuredClone(value);
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл составов РЧД повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла составов РЧД: ${filePath}`);
  }
  if (!state.rosters || typeof state.rosters !== 'object') {
    state.rosters = { attack: null, defense: null };
  }
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = { panelChannelId: null, panelMessageId: null };
  }
  for (const roster of Object.values(state.rosters)) {
    if (
      roster &&
      typeof roster === 'object' &&
      (!roster.aspects || typeof roster.aspects !== 'object' || Array.isArray(roster.aspects))
    ) {
      roster.aspects = {};
    }
  }
}

export class RchdRosterStore {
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
        throw new Error(`Не удалось разобрать JSON составов РЧД: ${filePath}`, {
          cause: error,
        });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new RchdRosterStore(filePath, state);
  }

  get(type) {
    return this.#state.rosters[type] ? clone(this.#state.rosters[type]) : null;
  }

  getPanel() {
    return clone(this.#state.meta);
  }

  async setPanel(channelId, messageId) {
    return this.#transaction((draft) => {
      draft.meta.panelChannelId = channelId;
      draft.meta.panelMessageId = messageId;
      return { result: () => clone(draft.meta) };
    });
  }

  getAll() {
    return clone(this.#state.rosters);
  }

  async save(type, roster) {
    return this.#transaction((draft) => {
      const aspects =
        roster.aspects && typeof roster.aspects === 'object' && !Array.isArray(roster.aspects)
          ? roster.aspects
          : {};
      draft.rosters[type] = { ...roster, aspects, type };
      return { result: () => clone(draft.rosters[type]) };
    });
  }

  async lockAll(now = new Date()) {
    return this.#transaction((draft) => {
      let count = 0;
      for (const roster of Object.values(draft.rosters)) {
        if (roster && !roster.lockedAt) {
          roster.lockedAt = now.toISOString();
          count += 1;
        }
      }
      return { result: () => count };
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
