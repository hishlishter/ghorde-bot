import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RchdStore } from '../src/lib/rchd-store.js';

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-rchd-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return RchdStore.open(path.join(directory, 'rchd.json'));
}

function application(overrides = {}) {
  return {
    id: 'rchd-1',
    guildId: '123456789012345678',
    channelId: '223456789012345678',
    messageId: '323456789012345678',
    userId: '423456789012345678',
    userName: 'Тестер',
    nick: 'Тестовый',
    honor: 5000,
    ...overrides,
  };
}

test('rchd store: создаёт заявку и не даёт дубль на рассмотрении', async (t) => {
  const store = await setup(t);
  const created = await store.createApplication(application());
  assert.equal(created.status, 'pending');
  assert.equal(store.findPendingByUser(created.userId).id, created.id);

  await assert.rejects(
    store.createApplication(application({ id: 'rchd-2', messageId: '423456789012345678' })),
    (error) => error.code === 'RCHD_PENDING',
  );
});

test('rchd store: принимает заявку и сохраняет формат', async (t) => {
  const store = await setup(t);
  const created = await store.createApplication(application());
  const { application: updated } = await store.updateApplication(created.id, (item) => {
    item.status = 'accepted';
    item.decision = 'full';
    item.decidedAt = new Date().toISOString();
    item.decidedBy = '523456789012345678';
    item.decidedByName = 'Офицер';
    return { changed: true };
  });

  assert.equal(updated.status, 'accepted');
  assert.equal(updated.decision, 'full');
  assert.equal(updated.decidedByName, 'Офицер');
  assert.equal(store.findPendingByUser(created.userId), null);
  assert.equal(store.findActiveByUser(created.userId).id, created.id);
  await assert.rejects(
    store.createApplication(application({ id: 'rchd-2', messageId: '423456789012345678' })),
    (error) => error.code === 'RCHD_PENDING',
  );
});

test('rchd store: сохраняет аспект заявки и ручной заявки', async (t) => {
  const store = await setup(t);
  const created = await store.createApplication(application({ aspect: 'support' }));
  assert.equal(created.aspect, 'support');
  assert.equal(store.get(created.id).aspect, 'support');

  const manual = await store.createManualApplication({
    userId: '733333333333333333',
    nick: 'Ручной',
    characterClass: 'priest',
    aspect: 'healing',
    decision: 'full',
  });
  assert.equal(manual.aspect, 'healing');
  assert.equal(manual.characterClass, 'priest');
});

test('rchd store: отмечает даты списка и снятия роли', async (t) => {
  const store = await setup(t);
  await store.markHonorList('2026-12-02');
  await store.markHonorCleanup('2026-12-03');
  assert.deepEqual(store.getHonorMeta(), {
    lastHonorListDate: '2026-12-02',
    lastHonorCleanupDate: '2026-12-03',
  });
});

test('rchd store: после отказа повторная заявка через 2 дня', async (t) => {
  const store = await setup(t);
  const created = await store.createApplication(application());
  await store.updateApplication(created.id, (item) => {
    item.status = 'rejected';
    item.decidedAt = new Date().toISOString();
    return { changed: true };
  });

  assert.ok(store.getReapplyCooldown(created.userId));
  await assert.rejects(
    store.createApplication(
      application({ id: 'rchd-2', userId: created.userId, messageId: '423456789012345678' }),
    ),
    (error) => {
      assert.equal(error.code, 'RCHD_REAPPLY_COOLDOWN');
      assert.ok(error.availableAt);
      return true;
    },
  );

  await store.updateApplication(created.id, (item) => {
    item.decidedAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    return { changed: true };
  });
  assert.equal(store.getReapplyCooldown(created.userId), null);
  const second = await store.createApplication(
    application({ id: 'rchd-2', userId: created.userId, messageId: '423456789012345678' }),
  );
  assert.equal(second.status, 'pending');
});

test('rchd store: сброс списка скрывает старые заявки', async (t) => {
  const store = await setup(t);
  await store.createApplication(application({ id: 'old', userId: '711111111111111111' }));
  await store.updateApplication('old', (item) => {
    item.status = 'accepted';
    item.decision = 'honor';
    return { changed: true };
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await store.resetRosterList('2026-12-02');
  await store.createApplication(application({ id: 'new', userId: '722222222222222222' }));
  await store.updateApplication('new', (item) => {
    item.status = 'accepted';
    item.decision = 'full';
    return { changed: true };
  });

  assert.deepEqual(store.listActiveApplications().map((item) => item.id), ['new']);
});
