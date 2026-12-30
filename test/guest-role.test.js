import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addRoleWithRetry,
  grantGuestRoleOnJoin,
  isPermanentRoleError,
  reconcileRecentGuestRoles,
} from '../src/lib/guest-role.js';

const GUILD_ID = 'guild-1';
const GUEST_ROLE_ID = 'role-guest';
const MEMBER_ROLE_ID = 'role-member';
const CONFIG = {
  guildId: GUILD_ID,
  guestRoleId: GUEST_ROLE_ID,
  memberRoleId: MEMBER_ROLE_ID,
};
const DAY_MS = 24 * 60 * 60 * 1000;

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

function transientError(message = 'connect timeout') {
  return Object.assign(new Error(message), { code: 'UND_ERR_CONNECT_TIMEOUT' });
}

function permanentError(code = 50013) {
  return Object.assign(new Error('Missing Permissions'), { code });
}

function createRole(id) {
  return { id };
}

function createMember(
  id,
  { bot = false, roleIds = [], joinedTimestamp = Date.now(), guildId = GUILD_ID } = {},
) {
  // Как и в discord.js, в кэше ролей участника всегда есть роль @everyone.
  const cache = new Map([[guildId, createRole(guildId)]]);
  for (const roleId of roleIds) cache.set(roleId, createRole(roleId));
  const addCalls = [];
  const state = { addImpl: null };
  return {
    id,
    user: { bot },
    guild: null,
    joinedTimestamp,
    addCalls,
    state,
    roles: {
      cache,
      async add(role, reason) {
        addCalls.push({ role, reason });
        if (state.addImpl) await state.addImpl(role, reason);
      },
    },
  };
}

function createGuild({ members = [], fetchRoleImpl } = {}) {
  const role = createRole(GUEST_ROLE_ID);
  const botMember = {
    permissions: { has: () => true },
    roles: { highest: { comparePositionTo: () => 1 } },
  };
  const cache = new Map(members.map((member) => [member.id, member]));
  const guild = {
    id: GUILD_ID,
    ownerId: 'owner',
    roles: {
      async fetch(id) {
        if (fetchRoleImpl) return fetchRoleImpl(id, role);
        return id === GUEST_ROLE_ID ? role : null;
      },
    },
    members: {
      cache,
      me: botMember,
      async fetch() {
        return cache;
      },
      async fetchMe() {
        return botMember;
      },
    },
  };
  for (const member of members) member.guild = guild;
  return { guild, role };
}

test('гостевая роль: повторяет выдачу при сетевых ошибках', async () => {
  const logger = createLogger();
  const sleeps = [];
  const member = createMember('user-1');
  let calls = 0;
  member.state.addImpl = async () => {
    calls += 1;
    if (calls <= 2) throw transientError();
  };

  const attempts = await addRoleWithRetry(member, createRole(GUEST_ROLE_ID), 'reason', {
    logger,
    retryDelaysMs: [10, 20],
    sleep: async (ms) => sleeps.push(ms),
  });

  assert.equal(attempts, 3);
  assert.equal(member.addCalls.length, 3);
  assert.deepEqual(sleeps, [10, 20]);
  assert.equal(logger.entries.warn.length, 2);
  assert.equal(logger.entries.error.length, 0);
});

test('гостевая роль: не повторяет при ошибке прав', async () => {
  const logger = createLogger();
  const sleeps = [];
  const member = createMember('user-1');
  let calls = 0;
  member.state.addImpl = async () => {
    calls += 1;
    throw permanentError(50013);
  };

  await assert.rejects(
    () =>
      addRoleWithRetry(member, createRole(GUEST_ROLE_ID), 'reason', {
        logger,
        retryDelaysMs: [10, 20],
        sleep: async (ms) => sleeps.push(ms),
      }),
    (error) => error.code === 50013,
  );

  assert.equal(calls, 1);
  assert.deepEqual(sleeps, []);
  assert.equal(logger.entries.warn.length, 0);
  assert.equal(isPermanentRoleError(permanentError(10007)), true);
});

test('гостевая роль: при входе повторяет и получение роли, и выдачу', async () => {
  const logger = createLogger();
  const sleeps = [];
  const member = createMember('user-2');
  let roleFetches = 0;
  const { guild, role } = createGuild({
    members: [member],
    fetchRoleImpl: (id, guestRole) => {
      roleFetches += 1;
      if (roleFetches === 1) throw transientError();
      return id === GUEST_ROLE_ID ? guestRole : null;
    },
  });
  let addAttempts = 0;
  member.state.addImpl = async () => {
    addAttempts += 1;
    if (addAttempts === 1) throw transientError();
  };

  const result = await grantGuestRoleOnJoin(member, CONFIG, logger, {
    retryDelaysMs: [5],
    sleep: async (ms) => sleeps.push(ms),
  });

  assert.deepEqual(result, { status: 'assigned', attempts: 2 });
  assert.equal(roleFetches, 2);
  assert.equal(addAttempts, 2);
  assert.equal(member.addCalls.at(-1).role, role);
  assert.deepEqual(sleeps, [5, 5]);
  assert.equal(logger.entries.error.length, 0);
  assert.equal(logger.entries.info.at(-1).message, 'Выдана гостевая роль');
});

test('гостевая роль: пропускает ботов, участников и тех, у кого роль уже есть', async () => {
  const logger = createLogger();
  const bot = createMember('bot-1', { bot: true });
  const withMemberRole = createMember('member-1', { roleIds: [MEMBER_ROLE_ID] });
  const withGuestRole = createMember('guest-1', { roleIds: [GUEST_ROLE_ID] });
  const member = createMember('user-3');
  createGuild({ members: [bot, withMemberRole, withGuestRole, member] });

  assert.equal((await grantGuestRoleOnJoin(bot, CONFIG, logger)).status, 'bot');
  assert.equal((await grantGuestRoleOnJoin(withMemberRole, CONFIG, logger)).status, 'member');
  assert.equal((await grantGuestRoleOnJoin(withGuestRole, CONFIG, logger)).status, 'already-has-role');
  assert.equal((await grantGuestRoleOnJoin(member, { guestRoleId: null }, logger)).status, 'disabled');

  const notFound = createMember('user-4');
  createGuild({ members: [notFound], fetchRoleImpl: () => null });
  const result = await grantGuestRoleOnJoin(notFound, CONFIG, logger, {
    retryDelaysMs: [],
    sleep: async () => {},
  });
  assert.equal(result.status, 'not-configured');
  assert.equal(logger.entries.warn.at(-1).message, 'Гостевая роль не найдена');

  const totalAdds = [bot, withMemberRole, withGuestRole, member, notFound].reduce(
    (sum, item) => sum + item.addCalls.length,
    0,
  );
  assert.equal(totalAdds, 0);
});

test('гостевая роль: при запуске догружает только недавних новичков без ролей (кроме @everyone)', async () => {
  const now = Date.now();
  const newcomer = createMember('newcomer', { joinedTimestamp: now - DAY_MS });
  const alreadyGuest = createMember('already-guest', {
    roleIds: [GUEST_ROLE_ID],
    joinedTimestamp: now - DAY_MS,
  });
  const alreadyMember = createMember('already-member', {
    roleIds: [MEMBER_ROLE_ID],
    joinedTimestamp: now - DAY_MS,
  });
  const manualRole = createMember('manual-role', {
    roleIds: ['role-other'],
    joinedTimestamp: now - DAY_MS,
  });
  const oldNewcomer = createMember('old-newcomer', { joinedTimestamp: now - 8 * DAY_MS });
  const botNewcomer = createMember('bot-newcomer', {
    bot: true,
    joinedTimestamp: now - DAY_MS,
  });
  const owner = createMember('owner', { joinedTimestamp: now - DAY_MS });
  const members = [
    newcomer,
    alreadyGuest,
    alreadyMember,
    manualRole,
    oldNewcomer,
    botNewcomer,
    owner,
  ];
  const { guild, role } = createGuild({ members });
  let fetchCalls = 0;
  guild.members.fetch = async () => {
    fetchCalls += 1;
  };
  const logger = createLogger();
  const client = {
    guilds: {
      async fetch(id) {
        assert.equal(id, GUILD_ID);
        return guild;
      },
    },
  };

  const result = await reconcileRecentGuestRoles(client, CONFIG, logger, {
    now,
    retryDelaysMs: [],
    sleep: async () => {
      throw new Error('Пауза не должна понадобиться');
    },
  });

  assert.deepEqual(result, { checked: 1, granted: 1, failed: 0 });
  assert.equal(fetchCalls, 1);
  assert.equal(newcomer.addCalls.length, 1);
  assert.equal(newcomer.addCalls[0].role, role);
  assert.match(newcomer.addCalls[0].reason, /догрузка при запуске/);
  for (const skipped of [alreadyGuest, alreadyMember, manualRole, oldNewcomer, botNewcomer, owner]) {
    assert.equal(skipped.addCalls.length, 0, `не должен трогать ${skipped.id}`);
  }
  assert.equal(logger.entries.error.length, 0);
});

test('гостевая роль: при запуске считает неудачные попытки и не роняет запуск', async () => {
  const now = Date.now();
  const newcomer = createMember('newcomer', { joinedTimestamp: now - DAY_MS });
  newcomer.state.addImpl = async () => {
    throw permanentError(50013);
  };
  const { guild } = createGuild({ members: [newcomer] });
  const logger = createLogger();
  const client = { guilds: { fetch: async () => guild } };

  const result = await reconcileRecentGuestRoles(client, CONFIG, logger, {
    now,
    retryDelaysMs: [10],
    sleep: async () => {
      throw new Error('При ошибке прав пауза не нужна');
    },
  });

  assert.deepEqual(result, { checked: 1, granted: 0, failed: 1 });
  assert.equal(newcomer.addCalls.length, 1);
  assert.equal(logger.entries.error.length, 1);
  assert.equal(logger.entries.error[0].message, 'Не удалось догрузить гостевую роль');
});

test('гостевая роль: без настройки роли сверка при запуске ничего не делает', async () => {
  const result = await reconcileRecentGuestRoles(
    {
      guilds: {
        fetch: async () => {
          throw new Error('Сервер не должен запрашиваться');
        },
      },
    },
    { guestRoleId: null },
    createLogger(),
  );

  assert.deepEqual(result, { checked: 0, granted: 0, failed: 0 });
});
