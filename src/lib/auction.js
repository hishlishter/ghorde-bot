import { AuctionError } from './errors.js';

const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSE_HOUR_UTC = 19; // 22:00 МСК
const ANTI_SNIPE_WINDOW_MS = 5 * 60 * 1000;
const MAX_EXTENSION_MS = 15 * 60 * 1000;

export function nextWednesdayDeadline(now = new Date()) {
  const msk = new Date(now.getTime() + MSK_OFFSET_MS);
  const todayClose = Date.UTC(
    msk.getUTCFullYear(),
    msk.getUTCMonth(),
    msk.getUTCDate(),
    CLOSE_HOUR_UTC,
    0,
    0,
    0,
  );

  if (msk.getUTCDay() === 3 && now.getTime() < todayClose) {
    return new Date(todayClose);
  }

  let days = (3 - msk.getUTCDay() + 7) % 7;
  if (days === 0) days = 7;
  return new Date(todayClose + days * DAY_MS);
}

export function maxDeadlineFor(baseDeadline) {
  return new Date(new Date(baseDeadline).getTime() + MAX_EXTENSION_MS);
}

export function nextBidAmount(lot) {
  return lot.currentBid === null ? lot.minBid : lot.currentBid + lot.step;
}

export function formatGold(amount) {
  return `${Number(amount).toLocaleString('ru-RU')} золота`;
}

export function isClosed(lot, now = Date.now()) {
  return lot.status !== 'active' || now >= Date.parse(lot.closesAt);
}

/**
 * Ставит следующий допустимый шаг. Если до закрытия ≤ 5 минут,
 * продлевает лот на 5 минут, но не дальше baseDeadline + 15 минут.
 */
export async function placeBid(store, { lotId, user, now = Date.now() }) {
  try {
    const found = store.findLot(lotId);
    const type = found?.type ?? 'champion';
    const { auction, meta } = await store.updateAuction((draft) => {
      if (draft.status !== 'active') {
        throw new AuctionError('Аукцион уже закрыт.', 'CLOSED');
      }

      const lot = draft.lots.find((item) => item.id === lotId);
      if (!lot) throw new AuctionError('Лот не найден.', 'LOT_NOT_FOUND');
      if (lot.status !== 'active') throw new AuctionError('Лот уже закрыт.', 'CLOSED');
      if (now >= Date.parse(lot.closesAt)) throw new AuctionError('Лот уже закрыт.', 'CLOSED');
      if (lot.currentBidderId === user.id) {
        throw new AuctionError('Вы уже лидируете в этом лоте.', 'ALREADY_LEADING');
      }

      const amount = nextBidAmount(lot);
      const previousBidderId = lot.currentBidderId;
      const previousBid = lot.currentBid;
      lot.currentBid = amount;
      lot.currentBidderId = user.id;
      lot.currentBidderName = user.name;
      lot.updatedAt = new Date(now).toISOString();

      let extended = false;
      const closeAt = Date.parse(lot.closesAt);
      if (closeAt - now <= ANTI_SNIPE_WINDOW_MS) {
        const maxAt = Date.parse(draft.maxDeadline);
        const nextClose = Math.min(closeAt + ANTI_SNIPE_WINDOW_MS, maxAt);
        if (nextClose > closeAt) {
          lot.closesAt = new Date(nextClose).toISOString();
          extended = true;
        }
      }

      return { lotId, extended, previousBidderId, previousBid };
    }, type);

    const lot = auction.lots.find((item) => item.id === meta.lotId);
    return {
      auction,
      lot,
      extended: Boolean(meta.extended),
      previousBidderId: meta.previousBidderId ?? null,
      previousBid: meta.previousBid ?? null,
    };
  } catch (error) {
    if (error.code === 'NOT_FOUND') {
      throw new AuctionError('Аукцион не найден.', 'NOT_FOUND');
    }
    throw error;
  }
}

/**
 * Закрывает лот. Возвращает changed=false, если он уже был закрыт.
 */
export async function closeLot(store, { lotId, now = Date.now() }) {
  const found = store.findLot(lotId);
  const type = found?.type ?? 'champion';
  const { auction, meta } = await store.updateAuction((draft) => {
    if (draft.status !== 'active') return { changed: false };
    const lot = draft.lots.find((item) => item.id === lotId);
    if (!lot) throw new AuctionError('Лот не найден.', 'LOT_NOT_FOUND');
    if (lot.status === 'closed') return { changed: false };
    if (now < Date.parse(lot.closesAt)) return { changed: false };

    lot.status = 'closed';
    lot.closedAt = new Date(now).toISOString();
    return { changed: true, lotId };
  }, type);

  if (!meta.changed) return { auction, lot: null, changed: false };
  return {
    auction,
    lot: auction.lots.find((item) => item.id === meta.lotId),
    changed: true,
  };
}

export function getLot(auction, lotId) {
  return auction?.lots.find((item) => item.id === lotId) ?? null;
}
