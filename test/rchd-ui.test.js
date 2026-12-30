import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RCHD_SIGNUP_BUTTON_ID,
  buildRchdAdminComponents,
  buildRchdAdminEmbed,
  buildRchdDecisionDm,
  buildRchdPanelComponents,
  buildRchdSignupModal,
  buildRchdTakeModal,
} from '../src/lib/rchd-ui.js';

function application(overrides = {}) {
  return {
    id: 'rchd-1',
    nick: 'Тестовый',
    honor: 5000,
    characterClass: 'bard',
    aspect: 'attack',
    canTransferClass: true,
    userId: '423456789012345678',
    status: 'pending',
    decision: null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedByName: null,
    ...overrides,
  };
}

test('rchd ui: панель содержит кнопку записи', () => {
  const [row] = buildRchdPanelComponents();
  assert.equal(row.components[0].data.custom_id, RCHD_SIGNUP_BUTTON_ID);
  assert.match(row.components[0].data.label, /РЧД/);
});

test('rchd ui: форма записи спрашивает ник, честь, класс, аспект и перелив', () => {
  const modal = buildRchdSignupModal().toJSON();
  const fields = modal.components.map((label) => label.component);
  assert.equal(fields.length, 5);
  assert.ok(fields.some((field) => field.custom_id === 'nick'));
  assert.ok(fields.some((field) => field.custom_id === 'honor'));
  const characterClass = fields.find((field) => field.custom_id === 'characterClass');
  assert.equal(characterClass.type, 3);
  assert.equal(characterClass.options.length, 11);
  const aspect = fields.find((field) => field.custom_id === 'aspect');
  assert.equal(aspect.type, 3);
  assert.deepEqual(
    aspect.options.map((option) => option.value),
    ['attack', 'defense', 'healing', 'support', 'suppression'],
  );
  assert.deepEqual(
    aspect.options.map((option) => option.emoji?.name),
    ['AA', 'AZ', 'AI', 'AP', 'AH'],
  );
  assert.ok(aspect.options.every((option) => option.emoji?.id));
  assert.ok(fields.some((field) => field.custom_id === 'canTransferClass'));
});

test('rchd ui: у админа две кнопки решения', () => {
  const [row] = buildRchdAdminComponents(application());
  assert.equal(row.components[0].data.label, 'Взять на РЧД');
  assert.equal(row.components[1].data.label, 'Отказать');
  assert.equal(row.components[0].data.disabled, false);
});

test('rchd ui: окно взятия предлагает за честью и фулл честь', () => {
  const modal = buildRchdTakeModal(application()).toJSON();
  const radio = modal.components[0].component;
  assert.equal(radio.type, 21);
  assert.deepEqual(
    radio.options.map((option) => option.value),
    ['honor', 'full'],
  );
  assert.match(JSON.stringify(modal), /Нападение/);
});

test('rchd ui: в заявке виден аспект', () => {
  const embed = buildRchdAdminEmbed(application({ aspect: 'defense' })).toJSON();
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.match(fields['Аспект'], /<:AZ:1587420209466310676>/);
  assert.match(fields['Аспект'], /Защита/);

  const legacy = buildRchdAdminEmbed(application({ aspect: undefined })).toJSON();
  const legacyFields = Object.fromEntries(legacy.fields.map((field) => [field.name, field.value]));
  assert.equal(legacyFields['Аспект'], '—');
});

test('rchd ui: после решения кнопки отключаются, в ЛС есть итог', () => {
  const accepted = application({
    status: 'accepted',
    decision: 'honor',
    decidedByName: 'Офицер',
    aspect: 'healing',
  });
  const embed = buildRchdAdminEmbed(accepted).toJSON();
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.match(fields['Статус'], /Взят/);
  assert.equal(fields['Формат'], 'За честью');
  const dm = buildRchdDecisionDm(accepted);
  assert.match(dm, /Вы взяты на РЧД/);
  assert.match(dm, /Исцеление/);

  const [row] = buildRchdAdminComponents(accepted);
  assert.equal(row.components[0].data.disabled, true);
  assert.equal(row.components[1].data.disabled, true);

  const rejected = application({ status: 'rejected', decidedByName: 'Офицер' });
  assert.match(buildRchdDecisionDm(rejected), /отказано/);
});
