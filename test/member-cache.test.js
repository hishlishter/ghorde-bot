import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getGuildWithMemberCache,
  refreshMemberCache,
  resolveMemberNameResolver,
} from '../src/lib/member-cache.js';

const CONFIG = { guildId: 'guild-1' };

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

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('member-cache: параллельные обновления объединяются в один запрос', async () => {
  const logger = createLogger();
  const fetchCalls = [];
  const gate = deferred();
  const guild = {
    members: {
      cache: new Map(),
      fetch(options) {
        fetchCalls.push(options);
        return gate.promise;
      },
    },
  };
  const client = { guilds: { fetch: async () => guild } };

  const first = refreshMemberCache(client, CONFIG, logger);
  const second = refreshMemberCache(client, CONFIG, logger);
  assert.equal(first, second);

  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(fetchCalls.length, 1);
  assert.deepEqual(fetchCalls[0], { force: true });

  await refreshMemberCache(client, CONFIG, logger);
  assert.equal(fetchCalls.length, 2);
  assert.equal(logger.entries.warn.length, 0);
});

test('member-cache: после ошибки обновление можно повторить', async () => {
  const logger = createLogger();
  let calls = 0;
  const guild = {
    members: {
      cache: new Map(),
      async fetch() {
        calls += 1;
        if (calls === 1) throw new Error('timeout');
      },
    },
  };
  const client = { guilds: { fetch: async () => guild } };

  await refreshMemberCache(client, CONFIG, logger);
  assert.equal(calls, 1);
  assert.equal(logger.entries.warn.length, 1);
  assert.equal(logger.entries.warn[0].message, 'Не удалось обновить список участников сервера');

  await refreshMemberCache(client, CONFIG, logger);
  assert.equal(calls, 2);
  assert.equal(logger.entries.warn.length, 1);
});

test('member-cache: резолвер имён строится по кэшу и не тянет участников каждый раз', async () => {
  const logger = createLogger();
  let refreshCalls = 0;
  const cache = new Map();
  const guild = {
    members: {
      cache,
      async fetch() {
        refreshCalls += 1;
        cache.set('42', {
          id: '42',
          displayName: 'Ова',
          user: { username: 'ova', globalName: 'OvaGlobal' },
        });
      },
    },
  };
  const client = {
    guilds: {
      async fetch(id) {
        assert.equal(id, CONFIG.guildId);
        return guild;
      },
    },
  };

  const resolver = await resolveMemberNameResolver(client, CONFIG, logger);
  assert.equal(refreshCalls, 1);
  assert.equal(resolver('ова'), '<@42>');
  assert.equal(resolver('OvaGlobal'), '<@42>');
  assert.equal(resolver('Неизвестный'), 'Неизвестный');

  const cachedGuild = await getGuildWithMemberCache(client, CONFIG, logger);
  assert.equal(cachedGuild, guild);
  assert.equal(refreshCalls, 1);

  const resolverAgain = await resolveMemberNameResolver(client, CONFIG, logger);
  assert.equal(resolverAgain('Ова'), '<@42>');
  assert.equal(refreshCalls, 1);
});

test('member-cache: если сервер недоступен, резолвер возвращает исходные имена', async () => {
  const logger = createLogger();
  const client = {
    guilds: {
      async fetch() {
        throw new Error('timeout');
      },
    },
  };

  const resolver = await resolveMemberNameResolver(client, CONFIG, logger);
  assert.equal(resolver('Ова'), 'Ова');
});
