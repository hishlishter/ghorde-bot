import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRchdSignupOpen, nextRchdSignupOpening } from '../src/lib/rchd-window.js';
import { rchdReminderActionFor } from '../src/lib/rchd-reminder.js';

test('rchd window: запись с воскресенья 22:00 до среды 15:00', () => {
  assert.equal(isRchdSignupOpen(new Date('2026-12-13T18:59:00Z')), false);
  assert.equal(isRchdSignupOpen(new Date('2026-12-13T19:00:00Z')), true);
  assert.equal(isRchdSignupOpen(new Date('2026-12-14T10:00:00Z')), true);
  assert.equal(isRchdSignupOpen(new Date('2026-12-16T11:59:00Z')), true);
  assert.equal(isRchdSignupOpen(new Date('2026-12-16T12:00:00Z')), false);
  assert.equal(isRchdSignupOpen(new Date('2026-12-17T10:00:00Z')), false);
});

test('rchd window: следующее открытие', () => {
  assert.equal(
    nextRchdSignupOpening(new Date('2026-12-13T18:59:00Z')).toISOString(),
    '2026-12-13T19:00:00.000Z',
  );
  assert.equal(
    nextRchdSignupOpening(new Date('2026-12-16T12:00:00Z')).toISOString(),
    '2026-12-20T19:00:00.000Z',
  );
  assert.equal(
    nextRchdSignupOpening(new Date('2026-12-17T10:00:00Z')).toISOString(),
    '2026-12-20T19:00:00.000Z',
  );
});

test('rchd reminder: напоминание в среду в 20:30', () => {
  assert.equal(rchdReminderActionFor(new Date('2026-12-16T17:29:00Z')), null);
  assert.deepEqual(rchdReminderActionFor(new Date('2026-12-16T17:30:00Z')), {
    dateKey: '2026-12-16',
  });
  assert.equal(rchdReminderActionFor(new Date('2026-12-17T17:30:00Z')), null);
});
