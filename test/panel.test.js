import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType } from 'discord.js';
import { ensurePanel, ensurePanelOnReady } from '../src/handlers/panel.js';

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

function createChannel({ fetchImpl, sendResult = { id: 'new-panel' } } = {}) {
  const calls = { fetch: 0, edit: 0, send: 0 };
  return {
    calls,
    channel: {
      id: 'panel-channel',
      type: ChannelType.GuildText,
      messages: {
        async fetch(id) {
          calls.fetch += 1;
          if (fetchImpl) return fetchImpl(id);
          return {
            id,
            async edit() {
              calls.edit += 1;
            },
          };
        },
      },
      async send() {
        calls.send += 1;
        return sendResult;
      },
    },
  };
}

function createStore(panelMessageId = 'old-panel') {
  const saved = [];
  const meta = { panelChannelId: 'panel-channel', panelMessageId };
  return {
    saved,
    getPanel: () => meta,
    async setPanel(channelId, messageId) {
      saved.push({ channelId, messageId });
    },
  };
}

function createClient(channel) {
  return {
    channels: {
      async fetch(id) {
        assert.equal(id, 'panel-channel');
        return channel;
      },
    },
  };
}

const CONFIG = { panelChannelId: 'panel-channel' };

test('панель: при сетевом таймауте не публикует дубль', async () => {
  const logger = createLogger();
  const store = createStore('old-panel');
  const timeout = Object.assign(new Error('Connect Timeout Error'), {
    code: 'UND_ERR_CONNECT_TIMEOUT',
  });
  const { channel, calls } = createChannel({
    fetchImpl: async () => {
      throw timeout;
    },
  });

  await assert.rejects(
    () => ensurePanel(createClient(channel), CONFIG, store, logger),
    (error) => error === timeout,
  );
  assert.equal(calls.fetch, 1);
  assert.equal(calls.send, 0);
  assert.equal(store.saved.length, 0);
  assert.equal(logger.entries.warn.length, 0);
});

test('панель: если старое сообщение удалено (10008), публикует новую', async () => {
  const logger = createLogger();
  const store = createStore('old-panel');
  const { channel, calls } = createChannel({
    fetchImpl: async () => {
      throw Object.assign(new Error('Unknown Message'), { code: 10008 });
    },
  });

  const message = await ensurePanel(createClient(channel), CONFIG, store, logger);

  assert.equal(message.id, 'new-panel');
  assert.equal(calls.send, 1);
  assert.deepEqual(store.saved, [{ channelId: 'panel-channel', messageId: 'new-panel' }]);
  assert.equal(logger.entries.warn.length, 1);
  assert.equal(logger.entries.warn[0].message, 'Старая панель не найдена, публикуем новую');
});

test('панель: существующее сообщение редактируется без отправки нового', async () => {
  const logger = createLogger();
  const store = createStore('old-panel');
  const { channel, calls } = createChannel();

  const message = await ensurePanel(createClient(channel), CONFIG, store, logger);

  assert.equal(message.id, 'old-panel');
  assert.equal(calls.edit, 1);
  assert.equal(calls.send, 0);
  assert.deepEqual(store.saved, [{ channelId: 'panel-channel', messageId: 'old-panel' }]);
});

test('панель: ensurePanelOnReady не роняет запуск при ошибке сети и пишет ERROR', async () => {
  const logger = createLogger();
  const store = createStore('old-panel');
  const timeout = new Error('network');
  const { channel, calls } = createChannel({
    fetchImpl: async () => {
      throw timeout;
    },
  });

  await ensurePanelOnReady(createClient(channel), CONFIG, store, logger);

  assert.equal(calls.send, 0);
  assert.equal(logger.entries.error.length, 1);
  assert.equal(logger.entries.error[0].message, 'Не удалось опубликовать панель подачи заявки');
});
