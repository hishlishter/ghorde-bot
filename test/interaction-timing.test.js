import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLOW_INTERACTION_MS,
  describeInteraction,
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
