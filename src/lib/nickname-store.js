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
    applications: {},
  };
}

function clone(value) {
  return structuredClone(value);
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл заявок на ник повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла заявок на ник: ${filePath}`);
  }
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = { panelChannelId: null, panelMessageId: null };
  }
  if (!state.applications || typeof state.applications !== 'object') {
    state.applications = {};
  }
}

export class NicknameStore {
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
        throw new Error(`Не удалось разобрать JSON заявок на ник: ${filePath}`, { cause: error });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new NicknameStore(filePath, state);
  }

  getPanel() {
    return clone(this.#state.meta);
  }

  get(id) {
    const application = this.#state.applications[id];
    return application ? clone(application) : null;
  }

  findPendingByUser(userId) {
    const application = Object.values(this.#state.applications).find(
      (item) => item.userId === userId && item.status === 'pending',
    );
    return application ? clone(application) : null;
  }

  async setPanel(channelId, messageId) {
    return this.#transaction((draft) => {
      draft.meta.panelChannelId = channelId;
      draft.meta.panelMessageId = messageId;
      return { result: () => clone(draft.meta) };
    });
  }

  async createApplication(input) {
    return this.#transaction((draft) => {
      const existing = Object.values(draft.applications).find(
        (item) => item.userId === input.userId && item.status === 'pending',
      );
      if (existing) {
        throw Object.assign(new Error('У пользователя уже есть заявка на смену ника'), {
          code: 'NICKNAME_PENDING',
        });
      }

      const application = {
        id: input.id ?? randomUUID(),
        guildId: input.guildId,
        channelId: input.channelId,
        messageId: input.messageId,
        userId: input.userId,
        userName: input.userName,
        currentNick: input.currentNick,
        oldNick: input.oldNick,
        newNick: input.newNick,
        status: 'pending',
        decidedAt: null,
        decidedBy: null,
        decidedByName: null,
        createdAt: new Date().toISOString(),
      };

      draft.applications[application.id] = application;
      return { result: () => clone(application) };
    });
  }

  async updateApplication(id, mutator) {
    return this.#transaction((draft) => {
      const application = draft.applications[id];
      if (!application) {
        throw Object.assign(new Error('Заявка на смену ника не найдена'), { code: 'NOT_FOUND' });
      }
      const meta = mutator(application);
      return { result: () => ({ application: clone(application), meta }) };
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
