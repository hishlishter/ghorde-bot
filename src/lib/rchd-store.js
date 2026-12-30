import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;
const REAPPLY_COOLDOWN_MS = 2 * 24 * 60 * 60 * 1000;

function reapplyAvailableAt(applications, userId, now = Date.now()) {
  let latest = null;
  for (const application of Object.values(applications)) {
    if (application.userId !== userId || application.status !== 'rejected' || !application.decidedAt) {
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
    meta: {
      panelChannelId: null,
      panelMessageId: null,
      lastHonorListDate: null,
      lastHonorCleanupDate: null,
      rosterResetAt: null,
      lastRosterResetDate: null,
      lastRosterRoleCleanupDate: null,
      lastRosterLockDate: null,
      lastRosterReminderDate: null,
    },
    applications: {},
  };
}

function clone(value) {
  return structuredClone(value);
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл РЧД повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла РЧД: ${filePath}`);
  }
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = {
      panelChannelId: null,
      panelMessageId: null,
      lastHonorListDate: null,
      lastHonorCleanupDate: null,
    };
  }
  if (!('lastHonorListDate' in state.meta)) state.meta.lastHonorListDate = null;
  if (!('lastHonorCleanupDate' in state.meta)) state.meta.lastHonorCleanupDate = null;
  if (!('rosterResetAt' in state.meta)) state.meta.rosterResetAt = null;
  if (!('lastRosterResetDate' in state.meta)) state.meta.lastRosterResetDate = null;
  if (!('lastRosterRoleCleanupDate' in state.meta)) {
    state.meta.lastRosterRoleCleanupDate = null;
  }
  if (!('lastRosterLockDate' in state.meta)) state.meta.lastRosterLockDate = null;
  if (!('lastRosterReminderDate' in state.meta)) state.meta.lastRosterReminderDate = null;
  if (!state.applications || typeof state.applications !== 'object') {
    state.applications = {};
  }
}

export class RchdStore {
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
        throw new Error(`Не удалось разобрать JSON РЧД: ${filePath}`, { cause: error });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new RchdStore(filePath, state);
  }

  getPanel() {
    return clone(this.#state.meta);
  }

  getHonorMeta() {
    return {
      lastHonorListDate: this.#state.meta.lastHonorListDate ?? null,
      lastHonorCleanupDate: this.#state.meta.lastHonorCleanupDate ?? null,
    };
  }

  getRosterResetMeta() {
    return {
      rosterResetAt: this.#state.meta.rosterResetAt ?? null,
      lastRosterResetDate: this.#state.meta.lastRosterResetDate ?? null,
      lastRosterRoleCleanupDate: this.#state.meta.lastRosterRoleCleanupDate ?? null,
      lastRosterLockDate: this.#state.meta.lastRosterLockDate ?? null,
      lastRosterReminderDate: this.#state.meta.lastRosterReminderDate ?? null,
    };
  }

  listActiveApplications() {
    const resetAt = this.#state.meta.rosterResetAt
      ? Date.parse(this.#state.meta.rosterResetAt)
      : 0;
    return Object.values(this.#state.applications)
      .filter(
        (item) =>
          item.status === 'accepted' &&
          (!resetAt || Date.parse(item.createdAt) >= resetAt),
      )
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .map((item) => clone(item));
  }

  async resetRosterList(dateKey, now = new Date()) {
    return this.#transaction((draft) => {
      draft.meta.rosterResetAt = now.toISOString();
      draft.meta.lastRosterResetDate = dateKey;
      return { result: () => clone(draft.meta) };
    });
  }

  async markRosterRoleCleanup(dateKey) {
    return this.#transaction((draft) => {
      draft.meta.lastRosterRoleCleanupDate = dateKey;
      return { result: () => clone(draft.meta) };
    });
  }

  async markRosterLock(dateKey) {
    return this.#transaction((draft) => {
      draft.meta.lastRosterLockDate = dateKey;
      return { result: () => clone(draft.meta) };
    });
  }

  async markRosterReminder(dateKey) {
    return this.#transaction((draft) => {
      draft.meta.lastRosterReminderDate = dateKey;
      return { result: () => clone(draft.meta) };
    });
  }

  async markHonorList(dateKey) {
    return this.#transaction((draft) => {
      draft.meta.lastHonorListDate = dateKey;
      return { result: () => clone(draft.meta) };
    });
  }

  async markHonorCleanup(dateKey) {
    return this.#transaction((draft) => {
      draft.meta.lastHonorCleanupDate = dateKey;
      return { result: () => clone(draft.meta) };
    });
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

  findActiveByUser(userId) {
    const resetAt = this.#state.meta.rosterResetAt
      ? Date.parse(this.#state.meta.rosterResetAt)
      : 0;
    const application = Object.values(this.#state.applications).find(
      (item) =>
        item.userId === userId &&
        (item.status === 'pending' ||
          (item.status === 'accepted' &&
            (!resetAt || Date.parse(item.createdAt) >= resetAt))),
    );
    return application ? clone(application) : null;
  }

  getReapplyCooldown(userId) {
    return reapplyAvailableAt(this.#state.applications, userId);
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
      const resetAt = draft.meta.rosterResetAt
        ? Date.parse(draft.meta.rosterResetAt)
        : 0;
      const existing = Object.values(draft.applications).find(
        (item) =>
          item.userId === input.userId &&
          (item.status === 'pending' ||
            (item.status === 'accepted' &&
              (!resetAt || Date.parse(item.createdAt) >= resetAt))),
      );
      if (existing) {
        throw Object.assign(new Error('У пользователя уже есть заявка на РЧД'), {
          code: 'RCHD_PENDING',
        });
      }

      const availableAt = reapplyAvailableAt(draft.applications, input.userId);
      if (availableAt) {
        const error = Object.assign(
          new Error('Повторная заявка на РЧД пока недоступна'),
          { code: 'RCHD_REAPPLY_COOLDOWN' },
        );
        error.availableAt = availableAt;
        throw error;
      }

      const application = {
        id: input.id ?? randomUUID(),
        guildId: input.guildId,
        channelId: input.channelId,
        messageId: input.messageId,
        userId: input.userId,
        userName: input.userName,
        nick: input.nick,
        honor: input.honor,
        characterClass: input.characterClass ?? null,
        aspect: input.aspect ?? null,
        canTransferClass: Boolean(input.canTransferClass),
        status: 'pending',
        decision: null,
        decidedAt: null,
        decidedBy: null,
        decidedByName: null,
        createdAt: new Date().toISOString(),
      };

      draft.applications[application.id] = application;
      return { result: () => clone(application) };
    });
  }

  async createManualApplication(input) {
    return this.#transaction((draft) => {
      const resetAt = draft.meta.rosterResetAt
        ? Date.parse(draft.meta.rosterResetAt)
        : 0;
      const existing = Object.values(draft.applications).find(
        (item) =>
          item.userId === input.userId &&
          (item.status === 'pending' ||
            (item.status === 'accepted' &&
              (!resetAt || Date.parse(item.createdAt) >= resetAt))),
      );
      if (existing) {
        throw Object.assign(new Error('У пользователя уже есть заявка на РЧД'), {
          code: 'RCHD_PENDING',
        });
      }

      const now = new Date().toISOString();
      const application = {
        id: randomUUID(),
        guildId: input.guildId,
        channelId: input.channelId ?? null,
        messageId: null,
        userId: input.userId,
        userName: input.userName ?? input.nick,
        nick: input.nick,
        honor: 0,
        characterClass: input.characterClass ?? null,
        aspect: input.aspect ?? null,
        canTransferClass: false,
        status: 'accepted',
        decision: input.decision,
        decidedAt: now,
        decidedBy: input.decidedBy ?? null,
        decidedByName: input.decidedByName ?? null,
        createdAt: now,
        manual: true,
      };

      draft.applications[application.id] = application;
      return { result: () => clone(application) };
    });
  }

  async updateApplication(id, mutator) {
    return this.#transaction((draft) => {
      const application = draft.applications[id];
      if (!application) {
        throw Object.assign(new Error('Заявка на РЧД не найдена'), { code: 'NOT_FOUND' });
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
