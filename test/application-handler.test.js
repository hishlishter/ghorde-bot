import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { FORM_VERSION, MODAL_ID_PREFIX } from '../src/content.js';
import { ApplicationError } from '../src/lib/applications.js';
import { handleApplicationButton, handleApplicationStep } from '../src/handlers/application.js';

const GUEST_ROLE_ID = 'role-guest';

function createInteraction({ customId, fields = {}, order = [], roleIds = null } = {}) {
  const calls = [];
  const interaction = {
    guildId: 'guild-1',
    customId,
    user: { id: 'user-1', username: 'Tester', bot: false },
    member: roleIds
      ? { roles: { cache: new Map(roleIds.map((id) => [id, { id }])) } }
      : undefined,
    deferred: false,
    replied: false,
    fields,
    calls,
    async showModal(modal) {
      order.push('showModal');
      calls.push({ name: 'showModal', modal });
    },
    async deferReply(options) {
      order.push('deferReply');
      calls.push({ name: 'deferReply', options });
      this.deferred = true;
    },
    async editReply(payload) {
      order.push('editReply');
      calls.push({ name: 'editReply', payload });
      this.replied = true;
    },
    async reply(payload) {
      order.push('reply');
      calls.push({ name: 'reply', payload });
      if (this.deferred || this.replied) {
        throw new Error('reply не должен вызываться после deferReply');
      }
      this.replied = true;
    },
    async followUp(payload) {
      order.push('followUp');
      calls.push({ name: 'followUp', payload });
      throw new Error('followUp не должен вызываться после deferReply');
    },
  };
  return interaction;
}

test('анкета: deferReply раньше сохранения черновика, ответ через editReply', async () => {
  const order = [];
  const draft = { step: 1, formVersion: FORM_VERSION, answers: {} };
  const saved = [];
  const store = {
    getDraft() {
      order.push('getDraft');
      return draft;
    },
    async saveDraft(value) {
      order.push('saveDraft');
      saved.push(value);
    },
    async deleteDraft() {
      order.push('deleteDraft');
    },
  };
  const values = {
    characterName: 'Ник',
    characterClass: 'Жрец',
    characterLevel: '100',
    name: 'Алексей',
    age: '25',
  };
  const interaction = createInteraction({
    customId: `${MODAL_ID_PREFIX}1`,
    order,
    fields: { getTextInputValue: (key) => values[key] },
  });

  await handleApplicationStep(interaction, { config: { guildId: 'guild-1' }, store });

  assert.deepEqual(order, ['deferReply', 'getDraft', 'saveDraft', 'editReply']);
  assert.equal(interaction.calls[0].options.flags, MessageFlags.Ephemeral);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].step, 2);
  assert.deepEqual(saved[0].answers, values);
  assert.equal(interaction.deferred, true);
  assert.match(interaction.calls[1].payload.content, /Шаг 1 сохранён/);
  assert.equal(interaction.calls[1].payload.components.length, 1);
});

test('анкета: при расхождении шага сразу подтверждает и предлагает перейти через editReply', async () => {
  const order = [];
  const draft = { step: 3, formVersion: FORM_VERSION, answers: {} };
  const store = {
    getDraft() {
      order.push('getDraft');
      return draft;
    },
    async saveDraft() {
      order.push('saveDraft');
    },
    async deleteDraft() {
      order.push('deleteDraft');
    },
  };
  const interaction = createInteraction({ customId: `${MODAL_ID_PREFIX}1`, order });

  await handleApplicationStep(interaction, { config: { guildId: 'guild-1' }, store });

  assert.deepEqual(order, ['deferReply', 'getDraft', 'editReply']);
  assert.match(interaction.calls[1].payload.content, /Анкета уже на шаге 3/);
  assert.equal(interaction.calls[1].payload.components.length, 1);
  assert.equal(interaction.deferred, true);
});

test('анкета: ошибка проверки после defer уходит в общий обработчик', async () => {
  const order = [];
  const draft = { step: 3, formVersion: FORM_VERSION, answers: {} };
  const store = {
    getDraft() {
      order.push('getDraft');
      return draft;
    },
    async saveDraft() {
      order.push('saveDraft');
    },
    async deleteDraft() {
      order.push('deleteDraft');
    },
  };
  const interaction = createInteraction({
    customId: `${MODAL_ID_PREFIX}3`,
    order,
    fields: {
      getTextInputValue: () => 'заполнено',
      getUploadedFiles: () => undefined,
    },
  });

  await assert.rejects(
    () => handleApplicationStep(interaction, { config: { guildId: 'guild-1' }, store }),
    (error) => error instanceof ApplicationError && error.code === 'NO_SCREENSHOT',
  );

  assert.deepEqual(order, ['deferReply', 'getDraft']);
  assert.equal(interaction.calls.length, 1);
  assert.equal(interaction.calls[0].name, 'deferReply');
  assert.equal(interaction.deferred, true);
});

test('анкета: без гостевой роли кнопка заявки отвечает отказом и не открывает форму', async () => {
  const order = [];
  const interaction = createInteraction({
    customId: 'open-application',
    order,
    roleIds: [],
  });
  const store = {
    findOpenByApplicant() {
      throw new Error('Проверка открытых заявок не должна вызываться для @everyone');
    },
  };

  await handleApplicationButton(interaction, {
    config: { guildId: 'guild-1', guestRoleId: GUEST_ROLE_ID },
    store,
  });

  assert.deepEqual(order, ['reply']);
  assert.match(interaction.calls[0].payload.content, /только участники с гостевой ролью/);
  assert.equal(interaction.calls[0].payload.flags, MessageFlags.Ephemeral);
});

test('анкета: участник с гостевой ролью открывает первый шаг', async () => {
  const order = [];
  const interaction = createInteraction({
    customId: 'open-application',
    order,
    roleIds: [GUEST_ROLE_ID],
  });
  const saved = [];
  const store = {
    findOpenByApplicant: () => false,
    getReapplyCooldown: () => null,
    getDraft: () => null,
    async saveDraft(draft) {
      order.push('saveDraft');
      saved.push(draft);
      return draft;
    },
  };

  await handleApplicationButton(interaction, {
    config: { guildId: 'guild-1', guestRoleId: GUEST_ROLE_ID },
    store,
  });

  assert.deepEqual(order, ['saveDraft', 'showModal']);
  assert.equal(saved[0].step, 1);
  assert.equal(interaction.calls[0].name, 'showModal');
  assert.ok(interaction.calls[0].modal);
});

test('анкета: отправка шага без гостевой роли отклоняется через editReply', async () => {
  const order = [];
  const interaction = createInteraction({
    customId: `${MODAL_ID_PREFIX}1`,
    order,
    roleIds: [],
  });
  const store = {
    getDraft() {
      throw new Error('Черновик не должен читаться без гостевой роли');
    },
  };

  await handleApplicationStep(interaction, {
    config: { guildId: 'guild-1', guestRoleId: GUEST_ROLE_ID },
    store,
  });

  assert.deepEqual(order, ['deferReply', 'editReply']);
  assert.match(interaction.calls[1].payload.content, /только участники с гостевой ролью/);
});
