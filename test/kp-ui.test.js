import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KP_CREATE_BUTTON_ID,
  KP_MY_BUTTON_ID,
  buildKpComponents,
  buildKpCreateModal,
  buildKpEditModal,
  buildKpEmbed,
  buildKpMyPanelComponents,
  buildKpPanelComponents,
  buildKpPanelEmbed,
  buildKpPersonalCard,
  buildKpTransferSelect,
} from '../src/lib/kp-ui.js';

const group = {
  id: 'kp-1',
  name: 'Ночной дозор',
  ownerId: '111111111111111111',
  memberIds: ['222222222222222222', '333333333333333333'],
  channelId: '444444444444444444',
  messageId: '555555555555555555',
};

test('kp ui: публичная панель и панель «Моя КП»', () => {
  assert.equal(buildKpPanelEmbed().toJSON().title, 'КП');
  assert.deepEqual(buildKpPanelComponents(), []);
  const [row] = buildKpMyPanelComponents();
  assert.equal(row.components[0].data.custom_id, KP_MY_BUTTON_ID);
});

test('kp ui: КП отправляется embed с кликабельными упоминаниями', () => {
  const embed = buildKpEmbed(group).toJSON();
  assert.equal(embed.title, 'Ночной дозор');
  assert.match(embed.description, /1\. <@111111111111111111>/);
  assert.match(embed.description, /2\. <@222222222222222222>/);
  assert.match(embed.description, /3\. <@333333333333333333>/);
});

test('kp ui: управление перенесено в личную карточку', () => {
  assert.deepEqual(buildKpComponents(group), []);

  const owner = buildKpPersonalCard(group, { isOwner: true });
  assert.match(owner.components[0].components[0].data.custom_id, /^kp:edit:/);
  assert.match(owner.components[0].components[1].data.custom_id, /^kp:transfer:/);
  assert.match(owner.components[0].components[2].data.custom_id, /^kp:delete:/);

  const transfer = buildKpTransferSelect(group, { '222222222222222222': 'Второй' });
  const transferSelect = transfer[0].toJSON().components[0];
  assert.equal(transferSelect.custom_id, 'kp:transfer-select:kp-1');
  assert.equal(transferSelect.options[0].label, 'Второй');

  const member = buildKpPersonalCard(group, { isOwner: false });
  assert.equal(member.components[0].components[0].data.custom_id, 'kp:leave');

  const empty = buildKpPersonalCard(null, { isAdmin: true });
  assert.equal(empty.components[0].components[0].data.custom_id, KP_CREATE_BUTTON_ID);
  assert.equal(empty.components[0].components[1].data.custom_id, 'kp:admin');
});

test('kp ui: модалки спрашивают название и используют User Select до 5 человек', () => {
  const create = buildKpCreateModal(5).toJSON();
  const nameLabel = create.components.find((item) => item.label === 'Название КП');
  const memberLabel = create.components.find((item) => item.label === 'Состав КП');
  assert.equal(nameLabel.component.custom_id, 'name');
  assert.equal(nameLabel.component.label, undefined);
  assert.equal(memberLabel.component.type, 5);
  assert.equal(memberLabel.component.max_values, 5);

  const edit = buildKpEditModal(group, 5).toJSON();
  assert.equal(edit.components[0].component.value, 'Ночной дозор');
  assert.equal(edit.components[1].component.default_values.length, 2);
});
