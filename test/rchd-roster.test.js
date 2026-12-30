import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RchdRosterStore } from '../src/lib/rchd-roster-store.js';
import {
  RCHD_CLASSES,
  buildBuilderEmbed,
  buildBuilderComponents,
  buildRosterEmbed,
  buildRosterPanelComponents,
  nextRchdDate,
  rosterMissingAspectIds,
} from '../src/lib/rchd-roster-ui.js';
import { rchdRosterCleanupActionFor } from '../src/lib/rchd-roster-cleanup.js';
import { rchdRosterLockActionFor } from '../src/lib/rchd-roster-lock.js';

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-rchd-roster-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return RchdRosterStore.open(path.join(directory, 'rosters.json'));
}

test('rchd roster store: сохраняет и читает составы отдельно', async (t) => {
  const store = await setup(t);
  await store.save('attack', {
    classes: { bard: ['111111111111111111'] },
    aspects: { '111111111111111111': 'attack' },
    messageId: '222222222222222222',
    channelId: '333333333333333333',
  });
  await store.save('defense', {
    classes: { priest: ['444444444444444444'] },
    messageId: '555555555555555555',
    channelId: '333333333333333333',
  });

  assert.equal(store.get('attack').classes.bard[0], '111111111111111111');
  assert.equal(store.get('attack').aspects['111111111111111111'], 'attack');
  assert.equal(store.get('defense').classes.priest[0], '444444444444444444');
  assert.deepEqual(store.get('defense').aspects, {});
});

test('rchd roster ui: все 11 классов и состав', () => {
  assert.equal(RCHD_CLASSES.length, 11);
  assert.deepEqual(
    RCHD_CLASSES.map((item) => item.label),
    [
      'Барды',
      'Варвары',
      'Волшебники',
      'Демонизи',
      'Жрецы',
      'Инженегры',
      'Мистики',
      'Негроманты',
      'Разведчики',
      'Храмовники',
      'Язычники',
    ],
  );

  const embed = buildRosterEmbed({
    type: 'attack',
    classes: { bard: ['111111111111111111'], priest: ['222222222222222222'] },
    aspects: { '111111111111111111': 'attack', '222222222222222222': 'healing' },
  }).toJSON();
  assert.match(embed.title, /АТАКА/);
  assert.match(embed.description, /\*\*Барды:\*\*/);
  assert.match(embed.description, /<@111111111111111111> <:AA:1587420151614148618>/);
  assert.match(embed.description, /<@222222222222222222> <:AI:1587420176431976518>/);

  const legacy = buildRosterEmbed({
    type: 'defense',
    classes: { bard: ['333333333333333333'] },
  }).toJSON();
  assert.match(legacy.description, /<@333333333333333333>/);
  assert.doesNotMatch(legacy.description, /<:A[A-Z]:/);
});

test('rchd roster ui: дата ближайшей среды и гильдия соперника', () => {
  assert.equal(nextRchdDate(new Date('2026-12-14T07:00:00Z')), '16 декабря 2026 г.');
  const embed = buildRosterEmbed({
    type: 'attack',
    classes: { bard: ['111111111111111111'] },
    opponent: 'Паритет',
    raidDate: '16 декабря 2026 г.',
  }).toJSON();
  assert.equal(embed.author.name, 'ПАРИТЕТ');
  assert.match(embed.title, /16 декабря 2026/);
});

test('rchd roster ui: конструктор показывает приоритетные заявки', () => {
  const embed = buildBuilderEmbed(
    {
      id: 'draft-1',
      type: 'attack',
      classes: {},
      aspects: {},
      pendingClass: null,
      pendingAspect: null,
      pendingUsers: [],
    },
    [
      {
        userId: '1',
        nick: 'Первый',
        honor: 100,
        decision: 'honor',
        characterClass: 'bard',
        aspect: 'attack',
        canTransferClass: true,
      },
      {
        userId: '2',
        nick: 'Второй',
        honor: 200,
        decision: 'full',
        characterClass: 'warrior',
        aspect: 'defense',
        canTransferClass: false,
      },
    ],
  ).toJSON();
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.match(fields['Записанные ЗА ЧЕСТЬЮ'], /<@1>/);
  assert.match(
    fields['Записанные ЗА ЧЕСТЬЮ'],
    /Барды, <:AA:1587420151614148618> Нападение \(ДА\)/,
  );
  assert.match(fields['Записанные С ПОЛНОЙ ЧЕСТЬЮ'], /<@2>/);
  assert.match(
    fields['Записанные С ПОЛНОЙ ЧЕСТЬЮ'],
    /Варвары, <:AZ:1587420209466310676> Защита \(НЕТ\)/,
  );
  assert.match(embed.description, /0\/12/);
});

test('rchd roster ui: конструктор показывает аспект в составе и предупреждает без него', () => {
  const embed = buildBuilderEmbed(
    {
      id: 'draft-aspects',
      type: 'defense',
      classes: {
        bard: ['111111111111111111', '222222222222222222'],
        warrior: [],
      },
      aspects: { '111111111111111111': 'attack' },
      pendingClass: 'bard',
      pendingAspect: 'support',
      pendingUsers: ['111111111111111111'],
    },
    [],
  ).toJSON();
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.match(embed.description, /Аспект: <:AP:1587420194148450455> \*\*Поддержка\*\*/);
  assert.match(embed.description, /⚠️ Без аспекта: <@222222222222222222>/);
  assert.match(fields['Текущий состав'], /<@111111111111111111> <:AA:1587420151614148618>/);

  assert.deepEqual(
    rosterMissingAspectIds({
      classes: { bard: ['111111111111111111', '222222222222222222'] },
      aspects: { '111111111111111111': 'attack' },
    }),
    ['222222222222222222'],
  );
});

test('rchd roster ui: конструктор выбирает аспект и игроков, кнопки включаются по готовности', () => {
  const draft = {
    id: 'draft-2',
    type: 'attack',
    classes: { bard: ['111111111111111111'] },
    aspects: { '111111111111111111': 'attack' },
    pendingClass: 'bard',
    pendingAspect: null,
    pendingUsers: ['111111111111111111'],
  };
  const rows = buildBuilderComponents(draft).map((row) => row.toJSON());
  const components = rows.flatMap((row) => row.components);
  const aspectSelect = components.find(
    (component) => component.custom_id === 'rchd-roster:aspect:draft-2',
  );
  assert.deepEqual(
    aspectSelect.options.map((option) => option.value),
    ['attack', 'defense', 'healing', 'support', 'suppression'],
  );
  assert.ok(aspectSelect.options.every((option) => !option.default));

  const addButton = components.find(
    (component) => component.custom_id === 'rchd-roster:add:draft-2',
  );
  assert.equal(addButton.disabled, true);
  const removeButton = components.find(
    (component) => component.custom_id === 'rchd-roster:remove:draft-2',
  );
  assert.equal(removeButton.disabled, false);
  const publishButton = components.find(
    (component) => component.custom_id === 'rchd-roster:publish:draft-2',
  );
  assert.equal(publishButton.disabled, true);
  assert.ok(rows.length <= 5);

  draft.pendingAspect = 'defense';
  draft.pendingUsers = ['222222222222222222'];
  draft.classificationQueue = [{ userId: '333333333333333333', classKey: 'bard', aspect: 'attack' }];
  const rows2 = buildBuilderComponents(draft).map((row) => row.toJSON());
  assert.equal(rows2.length, 5);
  const components2 = rows2.flatMap((row) => row.components);
  const aspectSelect2 = components2.find(
    (component) => component.custom_id === 'rchd-roster:aspect:draft-2',
  );
  assert.equal(
    aspectSelect2.options.find((option) => option.value === 'defense').default,
    true,
  );
  const addButton2 = components2.find(
    (component) => component.custom_id === 'rchd-roster:add:draft-2',
  );
  assert.equal(addButton2.disabled, false);
  const removeButton2 = components2.find(
    (component) => component.custom_id === 'rchd-roster:remove:draft-2',
  );
  assert.equal(removeButton2.disabled, true);
});

test('rchd roster ui: кнопки редактирования появляются после публикации', () => {
  const [createRow, editRow] = buildRosterPanelComponents({
    attack: { classes: {} },
    defense: null,
  }).map((row) => row.toJSON());
  assert.equal(createRow.components[0].label, 'Рейд АТАКА');
  assert.equal(editRow.components[0].disabled, false);
  assert.equal(editRow.components[1].disabled, true);

  const locked = buildRosterPanelComponents({
    attack: { classes: {}, lockedAt: '2026-12-02T19:00:00.000Z' },
    defense: null,
  })[1].toJSON();
  assert.equal(locked.components[0].disabled, true);
});

test('rchd roster cleanup: снятие роли в среду в 23:05', () => {
  assert.equal(rchdRosterCleanupActionFor(new Date('2026-12-02T20:04:00Z')), null);
  assert.deepEqual(rchdRosterCleanupActionFor(new Date('2026-12-02T20:05:00Z')), {
    dateKey: '2026-12-02',
  });
  assert.equal(rchdRosterCleanupActionFor(new Date('2026-12-03T20:05:00Z')), null);
});

test('rchd roster lock: списки закрываются в среду в 22:00', () => {
  assert.equal(rchdRosterLockActionFor(new Date('2026-12-02T18:59:00Z')), null);
  assert.deepEqual(rchdRosterLockActionFor(new Date('2026-12-02T19:00:00Z')), {
    dateKey: '2026-12-02',
  });
  assert.equal(rchdRosterLockActionFor(new Date('2026-12-03T19:00:00Z')), null);
});

test('rchd roster store: lockAll блокирует оба списка', async (t) => {
  const store = await setup(t);
  await store.save('attack', { classes: { bard: ['1'] } });
  await store.save('defense', { classes: { priest: ['2'] } });
  assert.equal(await store.lockAll(new Date('2026-12-02T19:00:00Z')), 2);
  assert.ok(store.get('attack').lockedAt);
  assert.ok(store.get('defense').lockedAt);
  assert.equal(await store.lockAll(new Date('2026-12-02T19:01:00Z')), 0);
});
