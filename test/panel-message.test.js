import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upsertChannelMessage } from '../src/lib/panel-message.js';

function createChannel({ fetchImpl, editImpl } = {}) {
  const calls = { fetch: 0, edit: 0, send: 0 };
  return {
    calls,
    channel: {
      messages: {
        async fetch(id) {
          calls.fetch += 1;
          if (fetchImpl) return fetchImpl(id);
          return {
            id,
            async edit(payload) {
              calls.edit += 1;
              if (editImpl) return editImpl(payload);
            },
          };
        },
      },
      async send(payload) {
        calls.send += 1;
        return { id: 'new-message', payload };
      },
    },
  };
}

test('panel-message: обновляет существующее сообщение без отправки нового', async () => {
  const { channel, calls } = createChannel();
  const message = await upsertChannelMessage(channel, 'old-message', { content: 'x' });
  assert.equal(message.id, 'old-message');
  assert.equal(calls.fetch, 1);
  assert.equal(calls.edit, 1);
  assert.equal(calls.send, 0);
});

test('panel-message: шлёт новое сообщение только при 10008 (Unknown Message)', async () => {
  const { channel, calls } = createChannel({
    fetchImpl: async () => {
      throw Object.assign(new Error('Unknown Message'), { code: 10008 });
    },
  });
  const message = await upsertChannelMessage(channel, 'old-message', { content: 'x' });
  assert.equal(message.id, 'new-message');
  assert.equal(calls.send, 1);

  const editGone = createChannel({
    editImpl: async () => {
      throw Object.assign(new Error('Unknown Message'), { code: 10008 });
    },
  });
  const second = await upsertChannelMessage(editGone.channel, 'old-message', { content: 'x' });
  assert.equal(second.id, 'new-message');
  assert.equal(editGone.calls.send, 1);
});

test('panel-message: при сетевом таймауте не создаёт дубль и пробрасывает ошибку', async () => {
  const timeout = Object.assign(new Error('Connect Timeout Error'), {
    code: 'UND_ERR_CONNECT_TIMEOUT',
  });
  const { channel, calls } = createChannel({
    fetchImpl: async () => {
      throw timeout;
    },
  });
  await assert.rejects(
    () => upsertChannelMessage(channel, 'old-message', { content: 'x' }),
    (error) => error === timeout,
  );
  assert.equal(calls.send, 0);

  const editTimeout = createChannel({
    editImpl: async () => {
      throw timeout;
    },
  });
  await assert.rejects(
    () => upsertChannelMessage(editTimeout.channel, 'old-message', { content: 'x' }),
    (error) => error === timeout,
  );
  assert.equal(editTimeout.calls.send, 0);
});

test('panel-message: без сохранённого ID сразу отправляет новое сообщение', async () => {
  const { channel, calls } = createChannel();
  const message = await upsertChannelMessage(channel, null, { content: 'x' });
  assert.equal(message.id, 'new-message');
  assert.equal(calls.fetch, 0);
  assert.equal(calls.send, 1);
});
