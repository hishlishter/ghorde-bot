import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType } from 'discord.js';
import { refreshKpMessages } from '../src/handlers/kp.js';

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

function createStore(groups) {
  const removed = [];
  return {
    removed,
    list: () => groups,
    async removeGroup(id) {
      removed.push(id);
    },
  };
}

function createClient({
  messageFetchImpl,
  editImpl,
  deletes = [],
} = {}) {
  const channel = {
    id: 'kp-channel',
    type: ChannelType.GuildText,
    messages: {
      async fetch(id) {
        return messageFetchImpl(id);
      },
    },
  };
  channel.messages.fetch = async (id) => {
    const message = await messageFetchImpl(id);
    message.edit = async (payload) => {
      if (editImpl) return editImpl(id, payload);
      return undefined;
    };
    return message;
  };

  const guild = {
    channels: {
      async fetch(id) {
        return {
          id,
          async delete(reason) {
            deletes.push({ type: 'voice', id, reason });
          },
        };
      },
    },
    roles: {
      async fetch(id) {
        return {
          id,
          async delete(reason) {
            deletes.push({ type: 'role', id, reason });
          },
        };
      },
    },
  };

  return {
    deletes,
    client: {
      channels: {
        async fetch(id) {
          if (id !== 'kp-channel') throw new Error('unexpected channel ' + id);
          return channel;
        },
      },
      guilds: {
        async fetch() {
          return guild;
        },
      },
    },
  };
}

const GUILD = { guildId: 'guild-1' };
const GROUP = {
  id: 'group-1',
  name: 'Тестовая КП',
  ownerId: 'owner-1',
  memberIds: ['owner-1'],
  channelId: 'kp-channel',
  messageId: 'message-1',
  roleId: 'role-1',
  voiceChannelId: 'voice-1',
};

test('КП при запуске: при сетевом таймауте запись и канал не удаляются', async () => {
  const logger = createLogger();
  const store = createStore([GROUP]);
  const timeout = Object.assign(new Error('Connect Timeout Error'), {
    code: 'UND_ERR_CONNECT_TIMEOUT',
  });
  const { client, deletes } = createClient({
    messageFetchImpl: async () => {
      throw timeout;
    },
  });

  await refreshKpMessages(client, GUILD, store, logger);

  assert.deepEqual(store.removed, []);
  assert.deepEqual(deletes, []);
  assert.equal(logger.entries.warn.length, 1);
  assert.equal(logger.entries.warn[0].message, 'Не удалось получить сообщение КП, запись сохранена');
  assert.equal(logger.entries.error.length, 0);
});

test('КП при запуске: при таймауте редактирования запись сохраняется', async () => {
  const logger = createLogger();
  const store = createStore([GROUP]);
  const timeout = Object.assign(new Error('Connect Timeout Error'), {
    code: 'UND_ERR_CONNECT_TIMEOUT',
  });
  const { client, deletes } = createClient({
    messageFetchImpl: async (id) => ({ id }),
    editImpl: async () => {
      throw timeout;
    },
  });

  await refreshKpMessages(client, GUILD, store, logger);

  assert.deepEqual(store.removed, []);
  assert.deepEqual(deletes, []);
  assert.equal(logger.entries.warn.length, 1);
  assert.equal(logger.entries.warn[0].message, 'Не удалось обновить сообщение КП, запись сохранена');
});

test('КП при запуске: при 10008 (сообщение удалено) запись и ассеты удаляются', async () => {
  const logger = createLogger();
  const store = createStore([GROUP]);
  const { client, deletes } = createClient({
    messageFetchImpl: async () => {
      throw Object.assign(new Error('Unknown Message'), { code: 10008 });
    },
  });

  await refreshKpMessages(client, GUILD, store, logger);

  assert.deepEqual(store.removed, ['group-1']);
  assert.deepEqual(deletes, [
    { type: 'voice', id: 'voice-1', reason: 'Удаление КП' },
    { type: 'role', id: 'role-1', reason: 'Удаление КП' },
  ]);
  assert.equal(logger.entries.warn.length, 1);
  assert.equal(
    logger.entries.warn[0].message,
    'Сообщение КП не найдено, запись и роль/канал удалены',
  );
});

test('КП при запуске: успешное обновление не трогает запись', async () => {
  const logger = createLogger();
  const store = createStore([GROUP]);
  let edited = null;
  const { client, deletes } = createClient({
    messageFetchImpl: async (id) => ({ id }),
    editImpl: async (id, payload) => {
      edited = { id, payload };
    },
  });

  await refreshKpMessages(client, GUILD, store, logger);

  assert.ok(edited);
  assert.equal(edited.id, 'message-1');
  assert.equal(edited.payload.embeds.length, 1);
  assert.deepEqual(store.removed, []);
  assert.deepEqual(deletes, []);
  assert.equal(logger.entries.warn.length, 0);
});
