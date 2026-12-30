import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AuctionStore } from '../src/lib/auction-store.js';
import { AuctionError } from '../src/lib/errors.js';
import {
  closeLot,
  formatGold,
  maxDeadlineFor,
  nextBidAmount,
  nextWednesdayDeadline,
  placeBid,
} from '../src/lib/auction.js';

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-auction-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await AuctionStore.open(path.join(directory, 'auctions.json'));
  const now = Date.now();
  const base = new Date(now + 10 * 60 * 1000).toISOString();
  const max = maxDeadlineFor(base).toISOString();
  const auction = await store.createAuction({
    guildId: '123456789012345678',
    channelId: '323456789012345678',
    baseDeadline: base,
    maxDeadline: max,
    minBid: 200000,
    bidStep: 100000,
    lots: [{ id: 'lot-1', messageId: '111111111111111111' }],
  });
  return { store, auction, lot: auction.lots[0] };
}

test('auction: следующая среда 22:00 МСК', () => {
  assert.equal(
    nextWednesdayDeadline(new Date('2026-12-02T18:00:00Z')).toISOString(),
    '2026-12-02T19:00:00.000Z',
  );
  assert.equal(
    nextWednesdayDeadline(new Date('2026-12-02T19:30:00Z')).toISOString(),
    '2026-12-09T19:00:00.000Z',
  );
  assert.equal(
    nextWednesdayDeadline(new Date('2026-11-30T10:00:00Z')).toISOString(),
    '2026-12-02T19:00:00.000Z',
  );
});

test('auction: ставки идут по шагу 100 000 и лидер не может перебить себя', async (t) => {
  const { store, lot } = await setup(t);
  assert.equal(nextBidAmount(lot), 200000);

  const first = await placeBid(store, {
    lotId: lot.id,
    user: { id: '1', name: 'Первый' },
    now: Date.now(),
  });
  assert.equal(first.lot.currentBid, 200000);

  const second = await placeBid(store, {
    lotId: lot.id,
    user: { id: '2', name: 'Второй' },
    now: Date.now(),
  });
  assert.equal(second.lot.currentBid, 300000);
  assert.equal(second.previousBidderId, '1');
  assert.equal(second.previousBid, 200000);

  await assert.rejects(
    placeBid(store, {
      lotId: lot.id,
      user: { id: '2', name: 'Второй' },
      now: Date.now(),
    }),
    (error) => error instanceof AuctionError && error.code === 'ALREADY_LEADING',
  );
});

test('auction: ставка в последние 5 минут продлевает лот до 22:15', async (t) => {
  const { store, lot } = await setup(t);
  const now = Date.now();
  await store.updateAuction((auction) => {
    auction.lots[0].closesAt = new Date(now + 2 * 60 * 1000).toISOString();
  });

  const result = await placeBid(store, {
    lotId: lot.id,
    user: { id: '1', name: 'Первый' },
    now,
  });

  assert.equal(result.extended, true);
  assert.ok(Date.parse(result.lot.closesAt) >= now + 6 * 60 * 1000);
});

test('auction: продление не выходит за 22:15', async (t) => {
  const { store, lot } = await setup(t);
  const now = Date.now();
  await store.updateAuction((auction) => {
    auction.maxDeadline = new Date(now + 2 * 60 * 1000).toISOString();
    auction.lots[0].closesAt = new Date(now + 60 * 1000).toISOString();
  });

  const result = await placeBid(store, {
    lotId: lot.id,
    user: { id: '1', name: 'Первый' },
    now,
  });

  assert.equal(Date.parse(result.lot.closesAt), now + 2 * 60 * 1000);
});

test('auction: лот закрывается только после дедлайна', async (t) => {
  const { store, lot } = await setup(t);
  const before = await closeLot(store, { lotId: lot.id, now: Date.now() });
  assert.equal(before.changed, false);

  const now = Date.parse(lot.closesAt) + 1;
  const result = await closeLot(store, { lotId: lot.id, now });
  assert.equal(result.changed, true);
  assert.equal(result.lot.status, 'closed');
});

test('auction: форматирование золота', () => {
  assert.match(formatGold(200000), /^200\s000 золота$/);
});
