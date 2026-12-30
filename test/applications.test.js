import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ApplicationStore } from '../src/lib/store.js';
import {
  ApplicationError,
  castVote,
  decideApplication,
  getTally,
  createBotApplication,
} from '../src/lib/applications.js';

const INPUT = {
  guildId: '123456789012345678',
  channelId: '323456789012345678',
  threadId: '823456789012345678',
  threadName: 'Тестовый — Жрец — 100',
  applicantId: '923456789012345678',
  applicantName: 'applicant',
};

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-app-service-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return ApplicationStore.open(path.join(directory, 'applications.json'));
}

test('applications: регистрирует форумную заявку', async (t) => {
  const store = await setup(t);
  const application = await createBotApplication(store, INPUT);
  assert.equal(application.status, 'open');
  assert.equal(application.threadId, INPUT.threadId);
});

test('applications: запрещает вторую открытую заявку', async (t) => {
  const store = await setup(t);
  await createBotApplication(store, INPUT);
  await assert.rejects(
    createBotApplication(store, { ...INPUT, threadId: '823456789012345679' }),
    (error) => error instanceof ApplicationError && error.code === 'OPEN_EXISTS',
  );
});

test('applications: голоса суммируются, меняются и не дублируются', async (t) => {
  const store = await setup(t);
  const application = await createBotApplication(store, INPUT);

  const first = await castVote(store, {
    applicationId: application.id,
    userId: '111111111111111111',
    choice: 'for',
  });
  assert.equal(first.changed, true);
  assert.equal(first.application.votes['111111111111111111'], 'for');

  const changed = await castVote(store, {
    applicationId: application.id,
    userId: '111111111111111111',
    choice: 'against',
  });
  assert.equal(changed.changed, true);
  assert.equal(changed.application.votes['111111111111111111'], 'against');
  assert.equal(Object.keys(changed.application.votes).length, 1);

  const same = await castVote(store, {
    applicationId: application.id,
    userId: '111111111111111111',
    choice: 'against',
  });
  assert.equal(same.changed, false);

  const tally = getTally(same.application, 2);
  assert.equal(tally.for, 0);
  assert.equal(tally.against, 1);
  assert.equal(tally.total, 1);
  assert.equal(tally.quorumReached, false);

  const another = await castVote(store, {
    applicationId: application.id,
    userId: '222222222222222222',
    choice: 'for',
  });
  const quorum = getTally(another.application, 2);
  assert.equal(quorum.for, 1);
  assert.equal(quorum.against, 1);
  assert.equal(quorum.quorumReached, true);

  const neutral = await castVote(store, {
    applicationId: application.id,
    userId: '333333333333333333',
    choice: 'neutral',
  });
  const neutralTally = getTally(neutral.application, 3);
  assert.equal(neutralTally.neutral, 1);
  assert.equal(neutralTally.total, 3);
  assert.equal(neutralTally.quorumReached, true);
});

test('applications: заявитель не может голосовать за себя', async (t) => {
  const store = await setup(t);
  const application = await createBotApplication(store, INPUT);
  await assert.rejects(
    castVote(store, {
      applicationId: application.id,
      userId: application.applicantId,
      choice: 'for',
    }),
    (error) => error instanceof ApplicationError && error.code === 'SELF_VOTE',
  );
});

test('applications: после решения голосовать нельзя', async (t) => {
  const store = await setup(t);
  const application = await createBotApplication(store, INPUT);
  const decided = await decideApplication(store, {
    applicationId: application.id,
    adminId: '333333333333333333',
    decision: 'accepted',
  });
  assert.equal(decided.status, 'accepted');

  await assert.rejects(
    castVote(store, {
      applicationId: application.id,
      userId: '111111111111111111',
      choice: 'for',
    }),
    (error) => error instanceof ApplicationError && error.code === 'CLOSED',
  );

  await assert.rejects(
    decideApplication(store, {
      applicationId: application.id,
      adminId: '333333333333333333',
      decision: 'rejected',
    }),
    (error) => error instanceof ApplicationError && error.code === 'CLOSED',
  );
});

test('applications: неизвестная заявка даёт понятную ошибку', async (t) => {
  const store = await setup(t);
  await assert.rejects(
    castVote(store, {
      applicationId: '00000000-0000-0000-0000-000000000000',
      userId: '111111111111111111',
      choice: 'for',
    }),
    (error) => error instanceof ApplicationError && error.code === 'NOT_FOUND',
  );
});

