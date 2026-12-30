import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ClassmastersStore } from '../src/lib/classmasters-store.js';
import {
  buildClassmastersEmbed,
  buildClassmastersPanelComponents,
} from '../src/lib/classmasters-ui.js';

async function setup(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'classmasters-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return ClassmastersStore.open(path.join(dir, 'classmasters.json'));
}

test('classmasters store: начальные данные и сохранение класса', async (t) => {
  const store = await setup(t);
  assert.deepEqual(
    store.getClass('bard').map((entry) => entry.name),
    ['Дора', 'ЧёрныйРусский', 'Беспощадность'],
  );
  await store.setClass('bard', [
    { id: '111111111111111111', name: 'Первый' },
    { name: 'Второй' },
  ]);
  await store.flush();
  assert.deepEqual(store.getClass('bard'), [
    { id: '111111111111111111', name: 'Первый' },
    { name: 'Второй' },
  ]);
});

test('classmasters ui: ники с id становятся упоминаниями', () => {
  const embed = buildClassmastersEmbed({
    bard: [{ id: '111111111111111111', name: 'Дора' }],
    warrior: [{ name: 'Влатимо' }],
    wizard: [],
    demonologist: [],
    priest: [],
    engineer: [],
    mystic: [],
    necromancer: [],
    scout: [],
    templar: [],
    pagan: [],
  }).toJSON();
  const bard = embed.fields.find((field) => field.name.includes('Бард'));
  assert.match(bard.name, /<:bard:/);
  assert.match(bard.value, /<@111111111111111111>/);
  const warrior = embed.fields.find((field) => field.name.includes('Воин'));
  assert.match(warrior.name, /<:warrior:/);
  assert.match(warrior.value, /Влатимо/);
  assert.equal(buildClassmastersPanelComponents()[0].toJSON().components.length, 1);
});
