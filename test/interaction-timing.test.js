import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  SLOW_INTERACTION_MS,
  appendInteractionTiming,
  describeInteraction,
  formatTimingLogLine,
  interactionTimingMeta,
} from '../src/lib/interaction-timing.js';

const fakeInteraction = (overrides) => ({
  user: { id: '111' },
  isChatInputCommand: () => false,
  isButton: () => false,
  isAnySelectMenu: () => false,
  isModalSubmit: () => false,
  isAutocomplete: () => false,
  ...overrides,
});

test('interaction-timing: определяет тип и имя interaction', () => {
  assert.deepEqual(
    describeInteraction(fakeInteraction({ isButton: () => true, customId: 'rchd_roster_open:attack' })),
    { kind: 'button', name: 'rchd_roster_open:attack' },
  );
  assert.deepEqual(
    describeInteraction(fakeInteraction({ isAnySelectMenu: () => true, customId: 'kp_admin_select' })),
    { kind: 'select', name: 'kp_admin_select' },
  );
  assert.deepEqual(
    describeInteraction(fakeInteraction({ isModalSubmit: () => true, customId: 'modal:step1' })),
    { kind: 'modal', name: 'modal:step1' },
  );
  assert.deepEqual(
    describeInteraction(fakeInteraction({ isChatInputCommand: () => true, commandName: 'say' })),
    { kind: 'command', name: 'say' },
  );
  assert.deepEqual(describeInteraction(fakeInteraction({})), { kind: 'unknown', name: '' });
});

test('interaction-timing: считает длительность и флаг slow', () => {
  const button = fakeInteraction({ isButton: () => true, customId: 'stats_search:open' });
  assert.deepEqual(interactionTimingMeta(button, 42.6), {
    kind: 'button',
    name: 'stats_search:open',
    userId: '111',
    durationMs: 43,
    slow: false,
  });
  const slow = interactionTimingMeta(button, SLOW_INTERACTION_MS + 0.4);
  assert.equal(slow.slow, true);
  assert.equal(slow.durationMs, SLOW_INTERACTION_MS);
  assert.equal(interactionTimingMeta(button, -5).durationMs, 0);
  assert.equal(interactionTimingMeta(button, Number.NaN).durationMs, 0);
});

test('interaction-timing: пишет замеры в JSONL-файл по строке на interaction', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ghorde-timing-'));
  try {
    const file = path.join(dir, 'interaction-timing.log');
    const now = new Date('2026-12-31T00:00:00.000Z');
    assert.equal(
      formatTimingLogLine({ kind: 'button', name: 'x', userId: '1', durationMs: 5, slow: false }, now),
      '{"ts":"2026-12-31T00:00:00.000Z","kind":"button","name":"x","userId":"1","durationMs":5,"slow":false}\n',
    );
    await appendInteractionTiming({ kind: 'button', name: 'a', userId: '1', durationMs: 12, slow: false }, file);
    await appendInteractionTiming({ kind: 'modal', name: 'b', userId: '2', durationMs: 1500, slow: true }, file);
    const lines = (await readFile(file, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 2);
    assert.equal(lines[0].name, 'a');
    assert.equal(lines[1].slow, true);
    assert.ok(lines[0].ts);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
