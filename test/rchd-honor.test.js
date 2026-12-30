import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  honorActionFor,
  moscowClock,
  runRchdHonorTick,
} from '../src/lib/rchd-honor.js';

test('rchd honor: московское время и день недели', () => {
  const clock = moscowClock(new Date('2026-12-02T19:00:00Z'));
  assert.equal(clock.day, 3);
  assert.equal(clock.minutes, 22 * 60);
  assert.equal(clock.dateKey, '2026-12-02');
});

test('rchd honor: список в среду не публикуется, в четверг снятие роли', () => {
  assert.equal(honorActionFor(new Date('2026-12-02T18:59:00Z')), null);
  assert.equal(honorActionFor(new Date('2026-12-02T19:00:00Z')), null);
  assert.equal(honorActionFor(new Date('2026-12-03T18:59:00Z')), null);
  assert.deepEqual(honorActionFor(new Date('2026-12-03T19:00:00Z')), {
    type: 'cleanup',
    dateKey: '2026-12-03',
  });
  assert.equal(honorActionFor(new Date('2026-12-04T19:00:00Z')), null);
});

test('rchd honor: в среду в 22:00 бот не обращается к каналу и не пишет список', async () => {
  let touched = false;
  const client = {
    guilds: {
      fetch: async () => {
        touched = true;
        throw new Error('список не должен собираться');
      },
    },
    channels: {
      fetch: async () => {
        touched = true;
        throw new Error('сообщение не должно отправляться');
      },
    },
  };

  await runRchdHonorTick(
    client,
    { rchdHonorRoleId: 'role', rchdHonorChannelId: 'channel' },
    { getHonorMeta: () => ({}) },
    { info() {}, error() {} },
    new Date('2026-12-02T19:00:00Z'),
  );

  assert.equal(touched, false);
});

test('rchd honor: в четверг роль снимается, но сообщение в канал не отправляется', async () => {
  const removed = [];
  let markedDate = null;
  let channelTouched = false;
  const role = { id: 'role', name: 'РЧестьД' };
  const members = new Map([
    [
      '1',
      {
        id: '1',
        displayName: 'Игрок',
        user: { bot: false },
        roles: {
          cache: new Set(['role']),
          remove: async (targetRole) => {
            removed.push(targetRole.id);
          },
        },
      },
    ],
  ]);
  const client = {
    guilds: {
      fetch: async () => ({
        roles: { fetch: async () => role },
        members: { fetch: async () => {}, cache: members },
      }),
    },
    channels: {
      fetch: async () => {
        channelTouched = true;
        throw new Error('сообщение о снятии роли не должно отправляться');
      },
    },
  };
  const store = {
    getHonorMeta: () => ({}),
    markHonorCleanup: async (dateKey) => {
      markedDate = dateKey;
    },
  };

  await runRchdHonorTick(
    client,
    { guildId: 'guild', rchdHonorRoleId: 'role' },
    store,
    { info() {}, warn() {} },
    new Date('2026-12-03T19:00:00Z'),
  );

  assert.deepEqual(removed, ['role']);
  assert.equal(markedDate, '2026-12-03');
  assert.equal(channelTouched, false);
});
