import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MessageFlags } from 'discord.js';
import { handleAuctionBidButton, scheduleAuctionTimers } from '../src/handlers/auction.js';
import { AuctionStore } from '../src/lib/auction-store.js';
import { formatGold, maxDeadlineFor, placeBid } from '../src/lib/auction.js';

function createClient({ failFirstEdit = false } = {}) {
  const client = {
    editAttempts: 0,
    edits: [],
    channels: {
      async fetch() {
        return {
          messages: {
            async fetch() {
              return {
                async edit(payload) {
                  client.editAttempts += 1;
                  if (failFirstEdit && client.editAttempts === 1) {
                    const error = new Error('Connect Timeout Error');
                    error.name = 'ConnectTimeoutError';
                    throw error;
                  }
                  client.edits.push(payload);
                },
              };
            },
          },
        };
      },
    },
  };
  return client;
}

function findField(embed, name) {
  return embed.data.fields.find((field) => field.name === name);
}

async function createHandlerStore(t, { bidder = null } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-auction-handler-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await AuctionStore.open(path.join(directory, 'auctions.json'));
  const now = Date.now();
  const base = new Date(now + 10 * 60 * 1000).toISOString();
  const auction = await store.createAuction({
    guildId: 'guild-1',
    channelId: 'channel-1',
    baseDeadline: base,
    maxDeadline: maxDeadlineFor(base).toISOString(),
    minBid: 200000,
    bidStep: 100000,
    lots: [{ id: 'lot-1', messageId: 'message-1' }],
  });
  if (bidder) {
    await placeBid(store, {
      lotId: auction.lots[0].id,
      user: bidder,
      now,
    });
  }
  return { store, auction, now };
}

function createLogger() {
  const entries = { info: [], warn: [], error: [] };
  return {
    entries,
    info(meta, message) {
      entries.info.push({ meta, message });
    },
    warn(meta, message) {
      entries.warn.push({ meta, message });
    },
    error(meta, message) {
      entries.error.push({ meta, message });
    },
  };
}

function createInteraction({ customId, userId = 'user-1', userName = 'Первый', deferError = null } = {}) {
  const calls = [];
  const order = [];
  return {
    customId,
    user: { id: userId, username: userName },
    member: { displayName: userName },
    deferred: false,
    replied: false,
    calls,
    order,
    async deferReply(options) {
      order.push('deferReply');
      calls.push({ name: 'deferReply', options });
      if (deferError) throw deferError;
      this.deferred = true;
    },
    async editReply(payload) {
      order.push('editReply');
      calls.push({ name: 'editReply', payload });
      this.replied = true;
    },
    async reply(payload) {
      order.push('reply');
      calls.push({ name: 'reply', payload });
      throw new Error('reply не должен вызываться после deferReply');
    },
    async followUp(payload) {
      order.push('followUp');
      calls.push({ name: 'followUp', payload });
      throw new Error('followUp не должен вызываться после deferReply');
    },
  };
}

test('аукцион: кнопка ставки сначала подтверждает нажатие, потом отвечает через editReply', async () => {
  const logger = createLogger();
  const interaction = createInteraction({ customId: 'auction:bid:missing-lot' });
  const auctionStore = {
    findLot() {
      interaction.order.push('findLot');
      return null;
    },
  };

  await handleAuctionBidButton(interaction, { config: {}, client: {}, auctionStore, logger });

  assert.deepEqual(interaction.order, ['deferReply', 'findLot', 'editReply']);
  assert.equal(interaction.calls[0].options.flags, MessageFlags.Ephemeral);
  assert.match(interaction.calls[1].payload.content, /Лот не найден или аукцион закрыт/);
  assert.equal(interaction.calls[1].payload.flags, undefined);
  assert.equal(logger.entries.error.length, 0);
});

test('аукцион: ошибка ставки приходит через editReply после раннего defer', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-auction-handler-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await AuctionStore.open(path.join(directory, 'auctions.json'));
  const now = Date.now();
  const base = new Date(now + 10 * 60 * 1000).toISOString();
  const auction = await store.createAuction({
    guildId: 'guild-1',
    channelId: 'channel-1',
    baseDeadline: base,
    maxDeadline: maxDeadlineFor(base).toISOString(),
    minBid: 200000,
    bidStep: 100000,
    lots: [{ id: 'lot-1', messageId: 'message-1' }],
  });
  await placeBid(store, {
    lotId: auction.lots[0].id,
    user: { id: 'user-1', name: 'Первый' },
    now,
  });

  const interaction = createInteraction({
    customId: `auction:bid:${auction.lots[0].id}`,
    userId: 'user-1',
  });
  const logger = createLogger();
  await handleAuctionBidButton(interaction, { config: {}, client: {}, auctionStore: store, logger });

  assert.deepEqual(interaction.order, ['deferReply', 'editReply']);
  assert.match(interaction.calls[1].payload.content, /Вы уже лидируете/);
  assert.equal(logger.entries.error.length, 0);
});

test('аукцион: после таймаута обновление сообщения лота повторяется', async (t) => {
  const { store, auction } = await createHandlerStore(t);
  const lotId = auction.lots[0].id;
  const interaction = createInteraction({
    customId: `auction:bid:${lotId}`,
    userId: 'user-1',
    userName: 'Первый',
  });
  const client = createClient({ failFirstEdit: true });
  const logger = createLogger();

  await handleAuctionBidButton(interaction, {
    config: {},
    client,
    auctionStore: store,
    logger,
  });

  assert.equal(client.editAttempts, 2);
  assert.equal(client.edits.length, 1);
  assert.match(interaction.calls[1].payload.content, /Ставка .* принята/);
  assert.match(findField(client.edits[0].embeds[0], 'Лидер').value, /Первый/);
  assert.match(findField(client.edits[0].embeds[0], 'Текущая ставка').value, /200\s000/);
  assert.equal(logger.entries.warn.length, 0);
});

test('аукцион: повторная ставка лидера обновляет устаревшее сообщение лота', async (t) => {
  const { store, auction } = await createHandlerStore(t, {
    bidder: { id: 'user-1', name: 'Первый' },
  });
  const lotId = auction.lots[0].id;
  const interaction = createInteraction({
    customId: `auction:bid:${lotId}`,
    userId: 'user-1',
    userName: 'Первый',
  });
  const client = createClient();
  const logger = createLogger();

  await handleAuctionBidButton(interaction, {
    config: {},
    client,
    auctionStore: store,
    logger,
  });

  assert.deepEqual(interaction.order, ['deferReply', 'editReply']);
  assert.match(interaction.calls[1].payload.content, /Вы уже лидируете/);
  assert.equal(client.edits.length, 1);
  assert.match(findField(client.edits[0].embeds[0], 'Лидер').value, /Первый/);
  assert.match(
    client.edits[0].components[0].components[0].data.label,
    new RegExp(formatGold(300000).replace(/\s/g, '\\s')),
  );
  assert.equal(logger.entries.warn.length, 0);
});

test('аукцион: лот закрывается, даже если таймер сработал на миллисекунду раньше дедлайна', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-auction-handler-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await AuctionStore.open(path.join(directory, 'auctions.json'));
  const now = Date.now();
  const base = new Date(now + 150).toISOString();
  const auction = await store.createAuction({
    guildId: 'guild-1',
    channelId: 'channel-1',
    baseDeadline: base,
    maxDeadline: maxDeadlineFor(base).toISOString(),
    minBid: 200000,
    bidStep: 100000,
    lots: [
      { id: 'lot-1', messageId: 'message-1' },
      { id: 'lot-2', messageId: 'message-2' },
    ],
  });
  await store.updateAuction((draft) => {
    draft.lots[1].closesAt = new Date(Date.parse(base) + 10 * 60 * 1000).toISOString();
  });

  const client = {
    channels: {
      async fetch() {
        return {
          isTextBased: () => true,
          messages: {
            async fetch() {
              return { async edit() {}, async delete() {} };
            },
          },
        };
      },
    },
  };
  const logger = createLogger();
  await scheduleAuctionTimers(client, {}, store, logger, 'champion');

  const deadline = Date.parse(base);
  const realNow = Date.now;
  let calls = 0;
  Date.now = () => {
    calls += 1;
    return calls === 1 ? deadline - 1 : deadline;
  };
  t.after(() => {
    Date.now = realNow;
  });

  await new Promise((resolve) => setTimeout(resolve, 300));

  const saved = store.findLot(auction.lots[0].id).lot;
  assert.equal(saved.status, 'closed');
  assert.equal(logger.entries.error.length, 0);
});

test('аукцион: если подтверждение не дошло (10062), ошибка пробрасывается и блокировка снимается', async () => {
  const logger = createLogger();
  const lotId = 'lot-expired';
  const expiredError = Object.assign(new Error('Unknown interaction'), { code: 10062 });
  const expiredInteraction = createInteraction({
    customId: `auction:bid:${lotId}`,
    deferError: expiredError,
  });
  const auctionStore = {
    findLot() {
      throw new Error('лот не должен запрашиваться');
    },
  };

  await assert.rejects(
    () => handleAuctionBidButton(expiredInteraction, { config: {}, client: {}, auctionStore, logger }),
    (error) => error.code === 10062,
  );
  assert.deepEqual(expiredInteraction.order, ['deferReply']);

  const recovery = createInteraction({ customId: `auction:bid:${lotId}` });
  await handleAuctionBidButton(recovery, {
    config: {},
    client: {},
    auctionStore: {
      findLot() {
        return null;
      },
    },
    logger,
  });
  assert.deepEqual(recovery.order, ['deferReply', 'editReply']);
  assert.match(recovery.calls[1].payload.content, /Лот не найден или аукцион закрыт/);
});
