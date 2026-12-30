import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NICKNAME_REQUEST_BUTTON_ID,
  buildNicknameAdminComponents,
  buildNicknameAdminEmbed,
  buildNicknameDm,
  buildNicknamePanelComponents,
  buildNicknameRequestModal,
} from '../src/lib/nickname-ui.js';

function application(overrides = {}) {
  return {
    id: 'nick-1',
    userId: '423456789012345678',
    userName: 'Тестер',
    currentNick: 'Тестер',
    oldNick: 'Старый',
    newNick: 'Новый',
    status: 'pending',
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedByName: null,
    ...overrides,
  };
}

test('nickname ui: панель содержит кнопку запроса', () => {
  const [row] = buildNicknamePanelComponents();
  assert.equal(row.components[0].data.custom_id, NICKNAME_REQUEST_BUTTON_ID);
});

test('nickname ui: форма спрашивает старый и новый ник', () => {
  const modal = buildNicknameRequestModal().toJSON();
  const fields = modal.components.flatMap((row) => row.components);
  assert.ok(fields.some((field) => field.custom_id === 'oldNick'));
  assert.ok(fields.some((field) => field.custom_id === 'newNick'));
});

test('nickname ui: админ видит ники и две кнопки', () => {
  const app = application();
  const embed = buildNicknameAdminEmbed(app).toJSON();
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.equal(fields['Старый игровой ник'], 'Старый');
  assert.equal(fields['Новый игровой ник'], 'Новый');

  const [row] = buildNicknameAdminComponents(app);
  assert.equal(row.components[0].data.label, 'Принять и переименовать');
  assert.equal(row.components[1].data.label, 'Отказать');
});

test('nickname ui: после решения кнопки отключены, ЛС содержит результат', () => {
  const accepted = application({ status: 'accepted', decidedByName: 'Офицер' });
  const [row] = buildNicknameAdminComponents(accepted);
  assert.equal(row.components[0].data.disabled, true);
  assert.match(buildNicknameDm(accepted), /ник на сервере изменён/);

  const rejected = application({ status: 'rejected', decidedByName: 'Офицер' });
  assert.match(buildNicknameDm(rejected), /отклонена/);
});
