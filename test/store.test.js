import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ApplicationStore } from '../src/lib/store.js';

const APPLICATION_INPUT = {
  guildId: '123456789012345678',
  channelId: '323456789012345678',
  threadId: '823456789012345678',
  threadName: 'Тестовый — Жрец — 100',
  applicantId: '923456789012345678',
  applicantName: 'test-user',
};

async function createTempStore(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-app-bot-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'applications.json');
  const store = await ApplicationStore.open(filePath);
  return { directory, filePath, store };
}

test('store: создаёт и сохраняет заявку, читает после перезапуска', async (t) => {
  const { filePath, store } = await createTempStore(t);
  const created = await store.createApplication(APPLICATION_INPUT);

  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(created.status, 'open');
  assert.deepEqual(created.votes, {});

  const reopened = await ApplicationStore.open(filePath);
  assert.equal(reopened.getApplication(created.id).threadName, APPLICATION_INPUT.threadName);
  assert.equal(reopened.findByThreadId(APPLICATION_INPUT.threadId).id, created.id);
  assert.equal(reopened.countOpen(), 1);
});

test('store: не создаёт две заявки для одной публикации', async (t) => {
  const { store } = await createTempStore(t);
  await store.createApplication(APPLICATION_INPUT);

  await assert.rejects(store.createApplication(APPLICATION_INPUT), (error) => {
    assert.equal(error.code, 'DUPLICATE_THREAD');
    return true;
  });
});

test('store: не создаёт две открытые заявки одного пользователя', async (t) => {
  const { store } = await createTempStore(t);
  await store.createApplication(APPLICATION_INPUT);

  await assert.rejects(
    store.createApplication({
      ...APPLICATION_INPUT,
      threadId: '823456789012345679',
    }),
    (error) => {
      assert.equal(error.code, 'OPEN_EXISTS');
      return true;
    },
  );
});

test('store: параллельные создания не обходят проверку', async (t) => {
  const { store } = await createTempStore(t);
  const results = await Promise.allSettled([
    store.createApplication(APPLICATION_INPUT),
    store.createApplication({ ...APPLICATION_INPUT, threadId: '823456789012345679' }),
  ]);

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(store.countOpen(), 1);
});

test('store: повторная заявка после отказа только через неделю', async (t) => {
  const { store } = await createTempStore(t);
  const application = await store.createApplication(APPLICATION_INPUT);
  await store.updateApplication(application.id, (draft) => {
    draft.status = 'rejected';
    draft.decidedAt = new Date().toISOString();
    return { changed: true };
  });

  assert.ok(store.getReapplyCooldown(APPLICATION_INPUT.guildId, APPLICATION_INPUT.applicantId));
  await assert.rejects(
    store.createApplication({
      ...APPLICATION_INPUT,
      threadId: '823456789012345679',
    }),
    (error) => {
      assert.equal(error.code, 'REAPPLY_COOLDOWN');
      assert.ok(error.availableAt);
      return true;
    },
  );

  await store.updateApplication(application.id, (draft) => {
    draft.decidedAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    return { changed: true };
  });
  assert.equal(
    store.getReapplyCooldown(APPLICATION_INPUT.guildId, APPLICATION_INPUT.applicantId),
    null,
  );
  const second = await store.createApplication({
    ...APPLICATION_INPUT,
    threadId: '823456789012345679',
  });
  assert.equal(second.status, 'open');
});

test('store: обновляет заявку и сохраняет изменения', async (t) => {
  const { filePath, store } = await createTempStore(t);
  const application = await store.createApplication(APPLICATION_INPUT);

  const { application: updated, meta } = await store.updateApplication(application.id, (draft) => {
    draft.votes[APPLICATION_INPUT.applicantId] = 'for';
    draft.controlMessageId = '111111111111111111';
    return { changed: true };
  });

  assert.equal(meta.changed, true);
  assert.equal(updated.controlMessageId, '111111111111111111');
  const reopened = await ApplicationStore.open(filePath);
  assert.equal(reopened.getApplication(application.id).votes[APPLICATION_INPUT.applicantId], 'for');
});

test('store: удаление заявки', async (t) => {
  const { store } = await createTempStore(t);
  const application = await store.createApplication(APPLICATION_INPUT);
  assert.equal(await store.removeApplication(application.id), true);
  assert.equal(store.getApplication(application.id), null);
  assert.equal(await store.removeApplication(application.id), false);
});

test('store: сообщает о повреждённом JSON', async (t) => {
  const { filePath } = await createTempStore(t);
  await writeFile(filePath, '{broken', 'utf8');
  await assert.rejects(ApplicationStore.open(filePath), /Не удалось разобрать JSON/);
});

test('store: сохраняет валидный JSON с версией схемы', async (t) => {
  const { filePath, store } = await createTempStore(t);
  await store.createApplication(APPLICATION_INPUT);
  const parsed = JSON.parse(await readFile(filePath, 'utf8'));
  assert.equal(parsed.version, 1);
  assert.equal(Object.keys(parsed.applications).length, 1);
});

test('store: сохраняет черновик и панель', async (t) => {
  const { store } = await createTempStore(t);
  await store.saveDraft({
    guildId: APPLICATION_INPUT.guildId,
    userId: APPLICATION_INPUT.applicantId,
    step: 3,
    answers: { name: 'Алексей' },
    screenshot: { url: 'https://example.com/a.png' },
    formVersion: 2,
  });

  assert.equal(store.getDraft(APPLICATION_INPUT.guildId, APPLICATION_INPUT.applicantId).step, 3);
  assert.equal(store.getDraft(APPLICATION_INPUT.guildId, APPLICATION_INPUT.applicantId).formVersion, 2);
  await store.setPanel('223456789012345678', '111111111111111111');
  assert.equal(store.getPanel().panelMessageId, '111111111111111111');
});

