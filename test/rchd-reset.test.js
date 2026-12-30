import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rchdResetActionFor, runRchdResetTick } from '../src/lib/rchd-reset.js';

test('rchd reset: сброс заявок в среду в 23:00 МСК', () => {
  assert.equal(rchdResetActionFor(new Date('2026-12-02T19:59:00Z')), null);
  assert.deepEqual(rchdResetActionFor(new Date('2026-12-02T20:00:00Z')), {
    dateKey: '2026-12-02',
  });
  assert.equal(rchdResetActionFor(new Date('2026-12-03T20:00:00Z')), null);
});

test('rchd reset: отчёт отправляется в рчд-честь-михаил, а не в рчд-желающие', async () => {
  const sent = [];
  let resetCalled = false;
  const client = {
    guilds: {
      fetch: async () => ({
        roles: { fetch: async () => ({ id: 'role', name: 'РЧестьД' }) },
        members: { fetch: async () => {}, cache: new Map() },
      }),
    },
    channels: {
      fetch: async (id) => {
        if (id !== 'honor-channel') return null;
        return {
          isTextBased: () => true,
          send: async (payload) => {
            sent.push({ id, payload });
          },
        };
      },
    },
  };
  const config = {
    guildId: 'guild',
    rchdAdminChannelId: 'admin-channel',
    rchdHonorChannelId: 'honor-channel',
    rchdHonorRoleId: 'role',
  };
  const store = {
    getRosterResetMeta: () => ({}),
    listActiveApplications: () => [],
    resetRosterList: async () => {
      resetCalled = true;
    },
  };

  await runRchdResetTick(
    client,
    config,
    store,
    null,
    { info() {}, warn() {} },
    new Date('2026-12-02T20:00:00Z'),
  );

  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, 'honor-channel');
  assert.match(sent[0].payload.content, /В списках РЧД участвуют/);
  assert.equal(resetCalled, true);
});
