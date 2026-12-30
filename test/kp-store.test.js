import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { KpStore } from '../src/lib/kp-store.js';

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-kp-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return KpStore.open(path.join(directory, 'kp.json'));
}

function group(overrides = {}) {
  return {
    id: 'kp-1',
    name: 'Ночной дозор',
    ownerId: '111111111111111111',
    memberIds: ['222222222222222222', '333333333333333333'],
    channelId: '444444444444444444',
    messageId: '555555555555555555',
    ...overrides,
  };
}

test('kp store: создаёт КП и не даёт вторую тому же лидеру', async (t) => {
  const store = await setup(t);
  const created = await store.createGroup(group());
  assert.equal(created.name, 'Ночной дозор');
  assert.equal(store.findByOwner(created.ownerId).id, created.id);
  assert.equal(store.findByMessageId(created.messageId).id, created.id);
  assert.equal(store.findByMember(created.memberIds[0]).id, created.id);
  assert.equal(store.findByMember('999999999999999999'), null);

  await assert.rejects(
    store.createGroup(group({ id: 'kp-2' })),
    (error) => error.code === 'KP_EXISTS',
  );
});

test('kp store: обновляет состав и удаляет КП', async (t) => {
  const store = await setup(t);
  const created = await store.createGroup(group());
  const { group: updated } = await store.updateGroup(created.id, (draft) => {
    draft.name = 'Дневной дозор';
    draft.memberIds = ['666666666666666666'];
    return { changed: true };
  });
  assert.equal(updated.name, 'Дневной дозор');
  assert.deepEqual(updated.memberIds, ['666666666666666666']);

  assert.equal(await store.removeGroup(created.id), true);
  assert.equal(store.get(created.id), null);
  assert.equal(store.findByMessageId(created.messageId), null);
});

test('kp store: хранит сутки блокировки после удаления админом', async (t) => {
  const store = await setup(t);
  await store.setCooldown('111111111111111111', Date.now() + 24 * 60 * 60 * 1000);
  assert.ok(store.getCooldown('111111111111111111'));
});

test('kp store: один игрок не может быть в двух КП', async (t) => {
  const store = await setup(t);
  await store.createGroup(group());
  await assert.rejects(
    store.createGroup(
      group({
        id: 'kp-2',
        ownerId: '999999999999999999',
        memberIds: ['222222222222222222'],
        messageId: '777777777777777777',
      }),
    ),
    (error) => {
      assert.equal(error.code, 'KP_MEMBERSHIP_CONFLICT');
      return true;
    },
  );
});

test('kp store: чистит пересечения в старых КП', async (t) => {
  const store = await setup(t);
  const first = await store.createGroup(group());
  await store.updateGroup(first.id, (draft) => {
    draft.createdAt = '2026-12-01T10:00:00.000Z';
    return { changed: true };
  });
  const second = await store.createGroup(
    group({
      id: 'kp-2',
      ownerId: '999999999999999999',
      memberIds: [],
      messageId: '777777777777777777',
    }),
  );
  await store.updateGroup(second.id, (draft) => {
    draft.memberIds = ['111111111111111111'];
    draft.createdAt = '2026-12-02T10:00:00.000Z';
    return { changed: true };
  });

  const cleanup = await store.cleanupMembershipConflicts();
  assert.ok(cleanup.removed.length > 0);
  assert.deepEqual(store.get(first.id).memberIds, ['222222222222222222', '333333333333333333']);
  assert.deepEqual(store.get(second.id).memberIds, []);
});
