import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NicknameStore } from '../src/lib/nickname-store.js';

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-nick-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return NicknameStore.open(path.join(directory, 'nicknames.json'));
}

function application(overrides = {}) {
  return {
    id: 'nick-1',
    guildId: '123456789012345678',
    channelId: '223456789012345678',
    messageId: '323456789012345678',
    userId: '423456789012345678',
    userName: 'Тестер',
    currentNick: 'Тестер',
    oldNick: 'Старый',
    newNick: 'Новый',
    ...overrides,
  };
}

test('nickname store: создаёт заявку и не даёт дубль', async (t) => {
  const store = await setup(t);
  const created = await store.createApplication(application());
  assert.equal(created.status, 'pending');
  assert.equal(store.findPendingByUser(created.userId).id, created.id);

  await assert.rejects(
    store.createApplication(application({ id: 'nick-2', messageId: '423456789012345678' })),
    (error) => error.code === 'NICKNAME_PENDING',
  );
});

test('nickname store: принимает заявку', async (t) => {
  const store = await setup(t);
  const created = await store.createApplication(application());
  const { application: updated } = await store.updateApplication(created.id, (item) => {
    item.status = 'accepted';
    item.decidedAt = new Date().toISOString();
    item.decidedBy = '523456789012345678';
    item.decidedByName = 'Офицер';
    return { changed: true };
  });

  assert.equal(updated.status, 'accepted');
  assert.equal(updated.decidedByName, 'Офицер');
  assert.equal(store.findPendingByUser(created.userId), null);
});
