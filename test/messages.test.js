import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  closeApplicationThread,
  notifyApplicant,
  refreshApplicationMessage,
} from '../src/lib/messages.js';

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

function createApplication(overrides = {}) {
  return {
    id: 'app-1',
    guildId: 'guild-1',
    channelId: 'channel-1',
    threadId: 'thread-1',
    threadName: 'Тестовый — Жрец — 100',
    controlMessageId: 'message-1',
    applicantId: 'user-1',
    applicantName: 'tester',
    status: 'accepted',
    answers: {
      characterName: 'Тестовый',
      characterClass: 'Жрец',
      characterLevel: '100',
      name: 'Тестер',
      age: '25',
    },
    consent: true,
    screenshot: { name: 'screenshot.png' },
    votes: {},
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    decidedBy: 'admin-1',
    decidedAt: '2026-01-01T11:00:00.000Z',
    ...overrides,
  };
}

function createThread({ failSend = false } = {}) {
  const order = [];
  const edits = [];
  const sent = [];
  const state = { locked: null, archived: null };
  return {
    order,
    edits,
    sent,
    state,
    thread: {
      id: 'thread-1',
      isThread: () => true,
      messages: {
        async edit(messageId, payload) {
          order.push('edit');
          edits.push({ messageId, payload });
        },
      },
      async send(payload) {
        order.push('send');
        sent.push(payload);
        if (failSend) throw new Error('send failed');
      },
      async setLocked(value) {
        order.push('lock');
        state.locked = value;
      },
      async setArchived(value) {
        order.push('archive');
        state.archived = value;
      },
    },
  };
}

test('messages: закрытие заявки обновляет сообщение, отправляет итог и закрывает ветку', async () => {
  const logger = createLogger();
  const { thread, order, edits, sent, state } = createThread();
  const application = createApplication();

  const warnings = await closeApplicationThread(
    { channels: { cache: new Map(), fetch: async () => thread } },
    application,
    logger,
    { quorum: 3, thread },
  );

  assert.deepEqual(warnings, []);
  assert.equal(sent.length, 1);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].messageId, 'message-1');
  assert.equal(state.locked, true);
  assert.equal(state.archived, true);
  // Итог и обновление сообщения идут до блокировки, блокировка — до архивации.
  assert.ok(order.indexOf('send') < order.indexOf('lock'));
  assert.ok(order.indexOf('edit') < order.indexOf('lock'));
  assert.ok(order.indexOf('lock') < order.indexOf('archive'));
  assert.equal(logger.entries.warn.length, 0);
});

test('messages: ошибка отправки итога не мешает закрыть ветку', async () => {
  const logger = createLogger();
  const { thread, state } = createThread({ failSend: true });

  const warnings = await closeApplicationThread(
    { channels: { cache: new Map(), fetch: async () => thread } },
    createApplication(),
    logger,
    { thread },
  );

  assert.ok(warnings.includes('Не удалось отправить итоговое сообщение.'));
  assert.equal(state.locked, true);
  assert.equal(state.archived, true);
  assert.equal(logger.entries.warn.length, 1);
});

test('messages: обновление сообщения использует PATCH по id без отдельного fetch', async () => {
  const logger = createLogger();
  let fetchCalls = 0;
  const edits = [];
  const thread = {
    isThread: () => true,
    messages: {
      async edit(messageId, payload) {
        edits.push({ messageId, payload });
      },
      async fetch() {
        fetchCalls += 1;
        throw new Error('fetch не должен вызываться');
      },
    },
  };

  const ok = await refreshApplicationMessage(
    { channels: { cache: new Map(), fetch: async () => thread } },
    createApplication(),
    3,
    logger,
    thread,
  );

  assert.equal(ok, true);
  assert.equal(fetchCalls, 0);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].messageId, 'message-1');
});

test('messages: уведомление заявителя берёт пользователя из кэша', async () => {
  const logger = createLogger();
  const messages = [];
  let fetchCalls = 0;
  const client = {
    users: {
      cache: new Map([
        ['user-1', { async send(payload) { messages.push(payload); } }],
      ]),
      async fetch() {
        fetchCalls += 1;
        throw new Error('fetch не должен вызываться');
      },
    },
  };

  const sent = await notifyApplicant(client, createApplication(), 'Текст', logger);

  assert.equal(sent, true);
  assert.equal(fetchCalls, 0);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].content, 'Текст');
});
