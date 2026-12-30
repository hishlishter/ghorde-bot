import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;
const REAPPLY_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function reapplyAvailableAt(applications, guildId, applicantId, now = Date.now()) {
  let latest = null;
  for (const application of Object.values(applications)) {
    if (
      application.guildId !== guildId ||
      application.applicantId !== applicantId ||
      application.status !== 'rejected' ||
      !application.decidedAt
    ) {
      continue;
    }
    const decidedAt = Date.parse(application.decidedAt);
    if (!Number.isFinite(decidedAt)) continue;
    if (!latest || decidedAt > latest) latest = decidedAt;
  }
  if (!latest) return null;
  const availableAt = latest + REAPPLY_COOLDOWN_MS;
  return availableAt > now ? new Date(availableAt).toISOString() : null;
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
    meta: { panelChannelId: null, panelMessageId: null },
    drafts: {},
    applications: {},
  };
}

function clone(value) {
  return structuredClone(value);
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл данных повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(
      `Неподдерживаемая версия файла данных (${state.version}); ожидалась ${SCHEMA_VERSION}: ${filePath}`,
    );
  }
  if (!state.applications || typeof state.applications !== 'object' || Array.isArray(state.applications)) {
    throw new Error(`В файле данных отсутствует объект applications: ${filePath}`);
  }
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = { panelChannelId: null, panelMessageId: null };
  }
  if (!state.drafts || typeof state.drafts !== 'object' || Array.isArray(state.drafts)) {
    state.drafts = {};
  }
}

export class StoreError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

/**
 * JSON-хранилище заявок с последовательными транзакциями.
 * Каждая мутация выполняется над копией состояния; файл сначала пишется
 * во временный файл и только затем атомарно заменяет основной.
 */
export class ApplicationStore {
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
      const raw = await readFile(filePath, 'utf8');
      state = JSON.parse(raw);
    } catch (error) {
      if (error.code === 'ENOENT') {
        state = initialState();
      } else if (error instanceof SyntaxError) {
        throw new Error(
          `Не удалось разобрать JSON в ${filePath}. Исправьте файл вручную или восстановите резервную копию.`,
          { cause: error },
        );
      } else {
        throw error;
      }
    }

    assertStateShape(state, filePath);
    return new ApplicationStore(filePath, state);
  }

  get filePath() {
    return this.#filePath;
  }

  getApplication(id) {
    const application = this.#state.applications[id];
    return application ? clone(application) : null;
  }

  findByThreadId(threadId) {
    const application = Object.values(this.#state.applications).find(
      (item) => item.threadId === threadId,
    );
    return application ? clone(application) : null;
  }

  findOpenByApplicant(guildId, applicantId) {
    const application = Object.values(this.#state.applications).find(
      (item) =>
        item.guildId === guildId &&
        item.applicantId === applicantId &&
        item.status === 'open',
    );
    return application ? clone(application) : null;
  }

  getReapplyCooldown(guildId, applicantId) {
    return reapplyAvailableAt(this.#state.applications, guildId, applicantId);
  }

  countOpen() {
    return Object.values(this.#state.applications).filter((item) => item.status === 'open').length;
  }

  listOpenApplications() {
    return Object.values(this.#state.applications)
      .filter((item) => item.status === 'open')
      .map((item) => clone(item));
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

  getDraft(guildId, userId) {
    const draft = this.#state.drafts[`${guildId}:${userId}`];
    return draft ? clone(draft) : null;
  }

  async saveDraft({ guildId, userId, step, answers, screenshot = null, formVersion = null }) {
    return this.#transaction((draft) => {
      const key = `${guildId}:${userId}`;
      const now = new Date().toISOString();
      const previous = draft.drafts[key];

      draft.drafts[key] = {
        guildId,
        userId,
        step,
        answers: { ...answers },
        screenshot,
        formVersion,
        startedAt: previous?.startedAt ?? now,
        updatedAt: now,
      };

      return { result: () => clone(draft.drafts[key]) };
    });
  }

  async deleteDraft(guildId, userId) {
    return this.#transaction((draft) => {
      const key = `${guildId}:${userId}`;
      const existed = Boolean(draft.drafts[key]);
      delete draft.drafts[key];
      return { result: () => existed };
    });
  }

  async createApplication(input) {
    return this.#transaction((draft) => {
      const duplicateThread = Object.values(draft.applications).find(
        (item) => item.threadId === input.threadId,
      );
      if (duplicateThread) {
        throw new StoreError('Заявка для этой публикации уже зарегистрирована', 'DUPLICATE_THREAD');
      }

      const openApplication = Object.values(draft.applications).find(
        (item) =>
          item.guildId === input.guildId &&
          item.applicantId === input.applicantId &&
          item.status === 'open',
      );
      if (openApplication) {
        throw new StoreError('У пользователя уже есть открытая заявка', 'OPEN_EXISTS');
      }

      const availableAt = reapplyAvailableAt(
        draft.applications,
        input.guildId,
        input.applicantId,
      );
      if (availableAt) {
        const error = new StoreError('Повторная заявка пока недоступна', 'REAPPLY_COOLDOWN');
        error.availableAt = availableAt;
        throw error;
      }

      const now = new Date().toISOString();
      const id = input.id ?? randomUUID();
      const application = {
        id,
        guildId: input.guildId,
        channelId: input.channelId,
        threadId: input.threadId,
        threadName: input.threadName,
        controlMessageId: input.controlMessageId ?? null,
        applicantId: input.applicantId,
        applicantName: input.applicantName,
        answers: { ...(input.answers ?? {}) },
        consent: Boolean(input.consent),
        screenshot: input.screenshot
          ? {
              name: input.screenshot.name,
              contentType: input.screenshot.contentType,
              size: input.screenshot.size,
            }
          : null,
        status: 'open',
        votes: {},
        createdAt: now,
        updatedAt: now,
        decidedBy: null,
        decidedAt: null,
      };

      draft.applications[id] = application;
      return { result: () => clone(application) };
    });
  }

  async updateApplication(id, mutator) {
    return this.#transaction((draft) => {
      const application = draft.applications[id];
      if (!application) {
        throw new StoreError('Заявка не найдена', 'NOT_FOUND');
      }

      const meta = mutator(application);
      return { result: () => ({ application: clone(application), meta }) };
    });
  }

  async removeApplication(id) {
    return this.#transaction((draft) => {
      if (!draft.applications[id]) return { result: () => false };
      delete draft.applications[id];
      return { result: () => true };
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
