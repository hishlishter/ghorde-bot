import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;

function initialState() {
  return {
    version: SCHEMA_VERSION,
    meta: {
      cycleNumber: 1,
      cdCount: 0,
      cycleStartedAt: null,
      ratingPanelChannelId: null,
      ratingPanelMessageId: null,
    },
    current: {
      id: randomUUID(),
      startedAt: new Date().toISOString(),
      battles: {},
    },
    archive: [],
  };
}

function normalizeState(state) {
  const initial = initialState();
  if (!state || typeof state !== 'object') return initial;
  if (state.version !== SCHEMA_VERSION) {
    throw new Error('Неподдерживаемая версия файла доминиона');
  }
  state.meta = { ...initial.meta, ...(state.meta ?? {}) };
  state.current = state.current ?? initial.current;
  state.current.battles = state.current.battles ?? {};
  state.archive = Array.isArray(state.archive) ? state.archive : [];
  return state;
}

export class DominionStore {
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
      if (error.code === 'ENOENT') state = initialState();
      else throw error;
    }
    return new DominionStore(filePath, normalizeState(state));
  }

  getState() {
    return structuredClone(this.#state);
  }

  getCurrentBattles() {
    return Object.values(this.#state.current.battles).map((battle) => structuredClone(battle));
  }

  getBattle(id) {
    const battle = this.#state.current.battles[id];
    return battle ? structuredClone(battle) : null;
  }

  getMeta() {
    return structuredClone(this.#state.meta);
  }

  getTop() {
    const groups = new Map();
    for (const battle of Object.values(this.#state.current.battles)) {
      if (battle.type !== 'champion') continue;
      const group = groups.get(battle.leader) ?? {
        leader: battle.leader,
        points: 0,
        wins: 0,
        losses: 0,
        rated: 0,
      };
      if (battle.won) {
        group.wins += 1;
        if (Number.isFinite(battle.rating) && battle.rating > 0) {
          group.points += battle.rating;
          group.rated += 1;
        }
      } else {
        group.losses += 1;
      }
      groups.set(battle.leader, group);
    }
    return [...groups.values()].sort(
      (a, b) =>
        b.points - a.points ||
        b.wins - a.wins ||
        a.losses - b.losses ||
        a.leader.localeCompare(b.leader, 'ru'),
    );
  }

  getNextUnratedWin() {
    return this.getCurrentBattles().find(
      (battle) => battle.type === 'champion' && battle.won && battle.rating === null,
    ) ?? null;
  }

  async setRatingPanel(channelId, messageId) {
    await this.#mutate((draft) => {
      draft.meta.ratingPanelChannelId = channelId;
      draft.meta.ratingPanelMessageId = messageId;
    });
  }

  async replaceBattles(battles, { cycleStartedAt = null } = {}) {
    return this.#mutate((draft) => {
      draft.current.battles = {};
      for (const battle of battles) {
        draft.current.battles[battle.id] = structuredClone(battle);
      }
      if (cycleStartedAt) draft.meta.cycleStartedAt = cycleStartedAt;
      return Object.keys(draft.current.battles).length;
    });
  }

  async addBattles(battles, { cdAdvance = 1 } = {}) {    return this.#mutate((draft) => {
      if (draft.meta.cdCount >= 4) {
        draft.archive.push({
          number: draft.meta.cycleNumber,
          startedAt: draft.meta.cycleStartedAt,
          battles: structuredClone(draft.current.battles),
        });
        draft.meta.cycleNumber += 1;
        draft.meta.cdCount = 0;
        draft.meta.cycleStartedAt = new Date().toISOString();
        draft.current = {
          id: randomUUID(),
          startedAt: draft.meta.cycleStartedAt,
          battles: {},
        };
      }
      for (const battle of battles) {
        if (!draft.current.battles[battle.id]) {
          draft.current.battles[battle.id] = structuredClone(battle);
        }
      }
      draft.meta.cdCount += cdAdvance;
      if (!draft.meta.cycleStartedAt) draft.meta.cycleStartedAt = draft.current.startedAt;
      return { cycleNumber: draft.meta.cycleNumber, cdCount: draft.meta.cdCount };
    });
  }

  async setRating(battleId, rating, userId) {
    return this.#mutate((draft) => {
      const battle = draft.current.battles[battleId];
      if (!battle) throw Object.assign(new Error('Бой не найден'), { code: 'NOT_FOUND' });
      if (battle.type !== 'champion' || !battle.won) {
        throw Object.assign(new Error('Оценивать можно только победные бои ЧД'), {
          code: 'NOT_RATEABLE',
        });
      }
      if (battle.rating !== null) {
        throw Object.assign(new Error('Оценка уже выставлена и не изменяется'), {
          code: 'ALREADY_RATED',
        });
      }
      if (![1, 2, 3].includes(Number(rating))) {
        throw Object.assign(new Error('Оценка должна быть от 1 до 3'), { code: 'BAD_RATING' });
      }
      battle.rating = Number(rating);
      battle.ratedBy = userId;
      battle.ratedAt = new Date().toISOString();
      return battle;
    });
  }

  async flush() {
    await this.#queue.catch(() => {});
  }

  #mutate(work) {
    const run = this.#queue.then(async () => {
      const draft = structuredClone(this.#state);
      const result = work(draft);
      await this.#persist(draft);
      this.#state = draft;
      return result;
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  async #persist(state) {
    await mkdir(path.dirname(this.#filePath), { recursive: true });
    const temp = `${this.#filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    await rename(temp, this.#filePath);
  }
}
