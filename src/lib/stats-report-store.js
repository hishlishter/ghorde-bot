import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA_VERSION = 1;
export const DEFAULT_MAX_STORED_REPORTS = 200;

function initialState() {
  return {
    version: SCHEMA_VERSION,
    reports: {},
  };
}

function normalizeState(state) {
  if (!state || typeof state !== 'object') return initialState();
  if (state.version !== SCHEMA_VERSION) {
    throw new Error('Неподдерживаемая версия файла снимков статистики');
  }
  if (!state.reports || typeof state.reports !== 'object' || Array.isArray(state.reports)) {
    throw new Error('Файл снимков статистики повреждён');
  }
  return {
    version: SCHEMA_VERSION,
    reports: state.reports,
  };
}

/**
 * Локальные снимки разобранных отчётов по ID исходного сообщения.
 * Нужны, чтобы кнопки на уже опубликованном отчёте не зависели от доступности
 * исходного сообщения и его вложения в канале статистики.
 */
export class StatsReportStore {
  #filePath;
  #state;
  #maxReports;
  #queue = Promise.resolve();

  constructor(filePath, state, { maxReports = DEFAULT_MAX_STORED_REPORTS } = {}) {
    this.#filePath = filePath;
    this.#state = state;
    this.#maxReports = Number.isFinite(maxReports)
      ? Math.max(1, Math.floor(maxReports))
      : DEFAULT_MAX_STORED_REPORTS;
  }

  static async open(filePath, { maxReports = DEFAULT_MAX_STORED_REPORTS } = {}) {
    let state;
    try {
      state = JSON.parse(await readFile(filePath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') state = initialState();
      else throw error;
    }
    return new StatsReportStore(filePath, normalizeState(state), { maxReports });
  }

  get(sourceMessageId) {
    const key = String(sourceMessageId ?? '').trim();
    if (!key) return null;
    const entry = this.#state.reports[key];
    return entry?.report ? structuredClone(entry.report) : null;
  }

  has(sourceMessageId) {
    const key = String(sourceMessageId ?? '').trim();
    return Boolean(key && this.#state.reports[key]?.report);
  }

  async save(sourceMessageId, report, { savedAt = new Date() } = {}) {
    const key = String(sourceMessageId ?? '').trim();
    if (!key) throw new Error('Не указан ID исходного сообщения');
    if (!report || typeof report !== 'object') {
      throw new TypeError('Нет данных статистики для сохранения');
    }
    const instant = savedAt instanceof Date ? savedAt : new Date(savedAt);
    if (Number.isNaN(instant.getTime())) throw new Error('Некорректная дата сохранения статистики');
    const savedAtIso = instant.toISOString();

    return this.#mutate((draft) => {
      draft.reports[key] = {
        savedAt: savedAtIso,
        report: structuredClone(report),
      };
      this.#prune(draft);
      return { savedAt: savedAtIso };
    });
  }

  async flush() {
    await this.#queue.catch(() => {});
  }

  #prune(draft) {
    const entries = Object.entries(draft.reports);
    if (entries.length <= this.#maxReports) return;
    entries.sort((a, b) => {
      const left = Date.parse(a[1]?.savedAt ?? '') || 0;
      const right = Date.parse(b[1]?.savedAt ?? '') || 0;
      return right - left || String(b[0]).localeCompare(String(a[0]));
    });
    for (const [id] of entries.slice(this.#maxReports)) delete draft.reports[id];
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
