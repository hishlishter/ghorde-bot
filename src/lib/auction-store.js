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
    auction: null,
    bannerAuction: null,
  };
}

function clone(value) {
  return structuredClone(value);
}

function assertStateShape(state, filePath) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error(`Файл аукциона повреждён: ${filePath}`);
  }
  if (state.version !== SCHEMA_VERSION) {
    throw new Error(`Неподдерживаемая версия файла аукциона: ${filePath}`);
  }
  if (!state.meta || typeof state.meta !== 'object') {
    state.meta = { panelChannelId: null, panelMessageId: null };
  }
  if (state.auction !== null && typeof state.auction !== 'object') {
    throw new Error(`Некорректные данные аукциона: ${filePath}`);
  }
  if (!('bannerAuction' in state)) state.bannerAuction = null;
  if (state.bannerAuction !== null && typeof state.bannerAuction !== 'object') {
    throw new Error(`Некорректные данные аукциона знамён: ${filePath}`);
  }
}

export class AuctionStore {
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
        throw new Error(`Не удалось разобрать JSON аукциона: ${filePath}`, { cause: error });
      } else {
        throw error;
      }
    }
    assertStateShape(state, filePath);
    return new AuctionStore(filePath, state);
  }

  getPanel() {
    return clone(this.#state.meta);
  }

  getAuction(type = 'champion') {
    const auction = type === 'banner' ? this.#state.bannerAuction : this.#state.auction;
    return auction ? clone(auction) : null;
  }

  getActiveAuction(type = 'champion') {
    const auction = type === 'banner' ? this.#state.bannerAuction : this.#state.auction;
    return auction?.status === 'active' ? clone(auction) : null;
  }

  findLot(lotId) {
    for (const type of ['champion', 'banner']) {
      const auction = this.getAuction(type);
      if (!auction) continue;
      const lot = auction.lots.find((item) => item.id === lotId);
      if (lot) return { auction, lot: clone(lot), type };
    }
    return null;
  }

  async setPanel(channelId, messageId) {
    return this.#transaction((draft) => {
      draft.meta.panelChannelId = channelId;
      draft.meta.panelMessageId = messageId;
      return { result: () => clone(draft.meta) };
    });
  }

  async createAuction(input, type = 'champion') {
    return this.#transaction((draft) => {
      const key = type === 'banner' ? 'bannerAuction' : 'auction';
      if (draft[key]?.status === 'active') {
        throw Object.assign(new Error('Аукцион уже идёт'), { code: 'AUCTION_ACTIVE' });
      }

      const now = new Date().toISOString();
      const auction = {
        id: input.id ?? randomUUID(),
        type,
        guildId: input.guildId,
        channelId: input.channelId,
        createdAt: now,
        baseDeadline: input.baseDeadline,
        maxDeadline: input.maxDeadline,
        status: 'active',
        summaryPosted: false,
        lots: input.lots.map((lot, index) => ({
          id: lot.id ?? randomUUID(),
          number: index + 1,
          messageId: lot.messageId ?? null,
          minBid: input.minBid,
          step: input.bidStep,
          currentBid: null,
          currentBidderId: null,
          currentBidderName: null,
          closesAt: input.baseDeadline,
          status: 'active',
          closedAt: null,
        })),
      };

      draft[key] = auction;
      return { result: () => clone(auction) };
    });
  }

  async updateAuction(mutator, type = 'champion') {
    return this.#transaction((draft) => {
      const key = type === 'banner' ? 'bannerAuction' : 'auction';
      if (!draft[key]) {
        throw Object.assign(new Error('Аукцион не найден'), { code: 'NOT_FOUND' });
      }
      const meta = mutator(draft[key]);
      return { result: () => ({ auction: clone(draft[key]), meta }) };
    });
  }

  async setLotMessage(lotId, messageId) {
    const found = this.findLot(lotId);
    const type = found?.type ?? 'champion';
    return this.updateAuction((auction) => {
      const lot = auction.lots.find((item) => item.id === lotId);
      if (!lot) throw Object.assign(new Error('Лот не найден'), { code: 'LOT_NOT_FOUND' });
      lot.messageId = messageId;
      return { changed: true };
    }, type);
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
