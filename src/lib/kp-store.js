import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;
export const KP_DELETE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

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
      myPanelChannelId: null,
      myPanelMessageId: null,
    },
    groups: {},
    cooldowns: {},
  };
}

function clone(value) {
  return structuredClone(value);
}

export function findMembershipConflicts(groups, userIds, excludeGroupId = null) {
  const wanted = new Set(userIds);
  const conflicts = [];
  for (const [groupId, group] of Object.entries(groups)) {
    if (groupId === excludeGroupId) continue;
    for (const userId of wanted) {
      if (group.ownerId === userId || group.memberIds.includes(userId)) {
        conflicts.push({ groupId, groupName: group.name, userId });
      }
    }
  }
  return conflicts;
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл КП повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла КП: ${filePath}`);
  }
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = {
      panelChannelId: null,
      panelMessageId: null,
      myPanelChannelId: null,
      myPanelMessageId: null,
    };
  }
  if (!('myPanelChannelId' in state.meta)) state.meta.myPanelChannelId = null;
  if (!('myPanelMessageId' in state.meta)) state.meta.myPanelMessageId = null;
  if (!state.groups || typeof state.groups !== 'object') state.groups = {};
  if (!state.cooldowns || typeof state.cooldowns !== 'object') state.cooldowns = {};
}

export class KpStore {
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
        throw new Error(`Не удалось разобрать JSON КП: ${filePath}`, { cause: error });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new KpStore(filePath, state);
  }

  getPanel() {
    return clone(this.#state.meta);
  }

  get(id) {
    const group = this.#state.groups[id];
    return group ? clone(group) : null;
  }

  list() {
    return Object.values(this.#state.groups).map((group) => clone(group));
  }

  findByOwner(ownerId) {
    const group = Object.values(this.#state.groups).find((item) => item.ownerId === ownerId);
    return group ? clone(group) : null;
  }

  findByMember(userId) {
    const group = Object.values(this.#state.groups).find(
      (item) => item.ownerId === userId || item.memberIds.includes(userId),
    );
    return group ? clone(group) : null;
  }

  findByMessageId(messageId) {
    const group = Object.values(this.#state.groups).find(
      (item) => item.messageId === messageId,
    );
    return group ? clone(group) : null;
  }

  getCooldown(ownerId) {
    const until = this.#state.cooldowns[ownerId]?.until;
    if (!until) return null;
    return Date.parse(until) > Date.now() ? until : null;
  }

  getConflicts(userIds, excludeGroupId = null) {
    return findMembershipConflicts(
      this.#state.groups,
      userIds,
      excludeGroupId,
    );
  }

  async setPanel(channelId, messageId) {
    return this.#transaction((draft) => {
      draft.meta.panelChannelId = channelId;
      draft.meta.panelMessageId = messageId;
      return { result: () => clone(draft.meta) };
    });
  }

  async setMyPanel(channelId, messageId) {
    return this.#transaction((draft) => {
      draft.meta.myPanelChannelId = channelId;
      draft.meta.myPanelMessageId = messageId;
      return { result: () => clone(draft.meta) };
    });
  }

  async createGroup(input) {
    return this.#transaction((draft) => {
      const existing = Object.values(draft.groups).find(
        (item) => item.ownerId === input.ownerId,
      );
      if (existing) {
        throw Object.assign(new Error('У лидера уже есть КП'), { code: 'KP_EXISTS' });
      }

      const group = {
        id: input.id ?? randomUUID(),
        name: input.name,
        ownerId: input.ownerId,
        memberIds: [...input.memberIds],
        channelId: input.channelId,
        messageId: input.messageId,
        roleId: input.roleId ?? null,
        voiceChannelId: input.voiceChannelId ?? null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const conflicts = findMembershipConflicts(draft.groups, [
        group.ownerId,
        ...group.memberIds,
      ]);
      if (conflicts.length > 0) {
        const error = Object.assign(
          new Error('Игрок уже состоит в другой КП'),
          { code: 'KP_MEMBERSHIP_CONFLICT' },
        );
        error.conflicts = conflicts;
        throw error;
      }

      draft.groups[group.id] = group;
      return { result: () => clone(group) };
    });
  }

  async updateGroup(id, mutator) {
    return this.#transaction((draft) => {
      const group = draft.groups[id];
      if (!group) {
        throw Object.assign(new Error('КП не найдена'), { code: 'NOT_FOUND' });
      }
      const meta = mutator(group, draft.groups);
      return { result: () => ({ group: clone(group), meta }) };
    });
  }

  async removeGroup(id) {
    return this.#transaction((draft) => {
      if (!draft.groups[id]) return { result: () => false };
      delete draft.groups[id];
      return { result: () => true };
    });
  }

  async setCooldown(ownerId, until) {
    return this.#transaction((draft) => {
      draft.cooldowns[ownerId] = { until: new Date(until).toISOString() };
      return { result: () => clone(draft.cooldowns[ownerId]) };
    });
  }

  async cleanupMembershipConflicts() {
    return this.#transaction((draft) => {
      const groups = Object.values(draft.groups).sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
      );
      const ownerGroups = new Map(groups.map((group) => [group.ownerId, group.id]));
      const assigned = new Map();
      const removed = [];

      for (const group of groups) {
        assigned.set(group.ownerId, group.id);
      }

      for (const group of groups) {
        const next = [];
        for (const memberId of group.memberIds) {
          if (memberId === group.ownerId) continue;
          const ownGroup = ownerGroups.get(memberId);
          if (ownGroup && ownGroup !== group.id) {
            removed.push({ userId: memberId, groupId: group.id });
            continue;
          }
          const otherGroup = assigned.get(memberId);
          if (otherGroup && otherGroup !== group.id) {
            removed.push({ userId: memberId, groupId: group.id });
            continue;
          }
          assigned.set(memberId, group.id);
          next.push(memberId);
        }
        if (next.length !== group.memberIds.length) {
          group.memberIds = next;
          group.updatedAt = new Date().toISOString();
        }
      }

      return { result: () => ({ removed, groups }) };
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
