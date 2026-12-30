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
  return { version: SCHEMA_VERSION, channels: {} };
}

function clone(value) {
  return structuredClone(value);
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл голосовых каналов повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла голосовых каналов: ${filePath}`);
  }
  if (!state.channels || typeof state.channels !== 'object') state.channels = {};
}

export class VoiceStore {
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
        throw new Error(`Не удалось разобрать JSON голосовых каналов: ${filePath}`, {
          cause: error,
        });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new VoiceStore(filePath, state);
  }

  list() {
    return Object.entries(this.#state.channels).map(([channelId, value]) => ({
      channelId,
      ...clone(value),
    }));
  }

  getByOwner(ownerId) {
    const entry = Object.entries(this.#state.channels).find(
      ([, value]) => value.ownerId === ownerId,
    );
    return entry ? { channelId: entry[0], ...clone(entry[1]) } : null;
  }

  async add(channelId, ownerId) {
    return this.#transaction((draft) => {
      draft.channels[channelId] = {
        ownerId,
        createdAt: new Date().toISOString(),
      };
      return { result: () => null };
    });
  }

  async remove(channelId) {
    return this.#transaction((draft) => {
      delete draft.channels[channelId];
      return { result: () => null };
    });
  }

  async updateOwner(channelId, ownerId) {
    return this.#transaction((draft) => {
      const entry = draft.channels[channelId];
      if (!entry) return { result: () => null };
      entry.ownerId = ownerId;
      return { result: () => clone(entry) };
    });
  }

  async removeByOwner(ownerId) {
    return this.#transaction((draft) => {
      const entries = Object.entries(draft.channels).filter(
        ([, value]) => value.ownerId === ownerId,
      );
      for (const [channelId] of entries) delete draft.channels[channelId];
      return { result: () => entries.map(([channelId]) => channelId) };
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
