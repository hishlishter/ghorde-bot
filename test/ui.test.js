import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApplicationComponents,
  buildApplicationDetailEmbeds,
  buildApplicationDetailsPayload,
  buildApplicationEmbed,
  buildApplicationStepModal,
  buildContinueComponents,
  buildDecisionLogEmbed,
  buildReviewConfirmation,
  buildThreadName,
} from '../src/lib/discord-ui.js';
import { APPLICATION_STEPS, TEXT_FIELDS } from '../src/content.js';

function application(overrides = {}) {
  return {
    id: '12345678-1234-1234-1234-123456789012',
    guildId: '123456789012345678',
    channelId: '323456789012345678',
    threadId: '823456789012345678',
    threadName: 'Тестовый — Жрец — 100',
    controlMessageId: '111111111111111111',
    applicantId: '923456789012345678',
    applicantName: 'tester',
    status: 'open',
    answers: Object.fromEntries(TEXT_FIELDS.map((field) => [field.key, `Ответ ${field.key}`])),
    consent: true,
    screenshot: { name: 'screenshot.png' },
    votes: {
      '111111111111111111': 'for',
      '222222222222222222': 'against',
      '333333333333333333': 'for',
      '444444444444444444': 'neutral',
    },
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    decidedBy: null,
    decidedAt: null,
    ...overrides,
  };
}

test('ui: в embed видны заявитель, голоса и статус', () => {
  const embed = buildApplicationEmbed(application(), { quorum: 5 }).toJSON();
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.match(embed.description, /<@923456789012345678>/);
  assert.match(embed.description, /Тестовый — Жрец — 100/);
  assert.match(fields['Голоса'], /За: \*\*2\*\*/);
  assert.match(fields['Голоса'], /Против: \*\*1\*\*/);
  assert.match(fields['Голоса'], /Нейтрален: \*\*1\*\*/);
  assert.match(fields['Кворум'], /4 \/ 5/);
  assert.match(fields['Статус'], /На рассмотрении/);
  assert.equal(embed.image.url, 'attachment://screenshot.png');
});

test('ui: все 4 шага анкеты укладываются в лимиты Discord', () => {
  assert.equal(APPLICATION_STEPS.length, 4);
  for (let step = 1; step <= APPLICATION_STEPS.length; step += 1) {
    const modal = buildApplicationStepModal(step).toJSON();
    assert.equal(modal.custom_id, `application:modal:${step}`);
    assert.ok(modal.title.length <= 45);
    assert.ok(modal.components.length <= 5);
    for (const label of modal.components) {
      assert.equal(label.type, 18);
      assert.ok(label.label.length <= 45);
      assert.ok((label.description ?? '').length <= 100);
    }
  }
});

test('ui: на третьем шаге загрузка скриншота, на четвёртом — согласие', () => {
  const step3 = buildApplicationStepModal(3).toJSON();
  assert.ok(step3.components.some((label) => label.component.type === 19));
  const step4 = buildApplicationStepModal(4).toJSON();
  assert.ok(step4.components.some((label) => label.component.type === 23));
});

test('ui: ник, класс и уровень находятся в первом окне', () => {
  const step1 = buildApplicationStepModal(1).toJSON();
  const ids = step1.components.map((label) => label.component.custom_id);
  assert.deepEqual(ids.slice(0, 3), ['characterName', 'characterClass', 'characterLevel']);
});

test('ui: подробная анкета и заголовок формируются из ответов', () => {
  const app = application({
    answers: {
      ...application().answers,
      characterName: 'Тестовый',
      characterClass: 'Жрец',
      characterLevel: '100',
      pve: 'https://calc.example/pve?id=1',
      pvp: 'https://calc.example/pvp?id=2',
    },
  });
  assert.equal(buildThreadName(app), 'Тестовый — Жрец — 100');
  const details = buildApplicationDetailEmbeds(app);
  assert.equal(details.length, 1);
  const values = details.flatMap((embed) => embed.toJSON().fields.map((field) => field.value));
  assert.ok(values.some((value) => value.includes('[Открыть PvE](https://calc.example/pve?id=1)')));
  assert.ok(values.some((value) => value.includes('[Открыть PvP](https://calc.example/pvp?id=2)')));

  const payload = buildApplicationDetailsPayload(app);
  assert.equal(Array.isArray(payload.embeds), true);
  assert.equal(payload.embeds.length, 1);
  assert.equal(payload.embeds.every((embed) => !Array.isArray(embed)), true);
});

test('ui: кнопка продолжения открывает нужный шаг', () => {
  const [row] = buildContinueComponents(2, 'Продолжить');
  assert.equal(row.components[0].data.custom_id, 'application:continue:2');
  assert.equal(row.components[0].data.label, 'Продолжить');
});

test('ui: после закрытия кнопки отключены', () => {
  const open = buildApplicationComponents(application());
  const closed = buildApplicationComponents(application({ status: 'accepted' }));

  assert.equal(open.length, 2);
  assert.equal(open[0].components.every((button) => button.data.disabled === false), true);
  assert.equal(closed[0].components.every((button) => button.data.disabled === true), true);
  assert.equal(closed[1].components.every((button) => button.data.disabled === true), true);
});

test('ui: подтверждение содержит корректные customId', () => {
  const confirmation = buildReviewConfirmation(application(), 'accept', {
    memberRoleId: '423456789012345678',
  });
  const buttons = confirmation.components[0].components;
  assert.equal(buttons[0].data.custom_id, 'review:do:accept:12345678-1234-1234-1234-123456789012');
  assert.equal(buttons[1].data.custom_id, 'review:cancel');
});

test('ui: в журнале решения есть ссылка на публикацию', () => {
  const embed = buildDecisionLogEmbed(
    application({ status: 'rejected', decidedAt: '2026-01-02T10:00:00.000Z' }),
    { adminId: '333333333333333333' },
  ).toJSON();
  const publication = embed.fields.find((field) => field.name === 'Публикация');
  assert.match(publication.value, /discord\.com\/channels\/123456789012345678\/823456789012345678/);
});
