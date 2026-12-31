import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GREETING,
  NEW_YEAR_EPOCH,
  NEW_YEAR_GREETING_TITLE,
  buildEditedComponents,
  findFirstTextContent,
  formatRemaining,
  prepareCountdownTemplate,
  renderCountdown,
} from '../src/lib/newyear-countdown.js';

test('newyear-countdown: formatRemaining форматирует часы, минуты и секунды', () => {
  assert.equal(formatRemaining(0), '0 сек');
  assert.equal(formatRemaining(-5000), '0 сек');
  assert.equal(formatRemaining(9000), '9 сек');
  assert.equal(formatRemaining(125000), '2 мин 05 сек');
  assert.equal(formatRemaining(3661000), '1 ч 01 мин 01 сек');
  assert.equal(formatRemaining(20 * 3600 * 1000 + 59 * 60 * 1000 + 42 * 1000), '20 ч 59 мин 42 сек');
  // округление вверх: 4.2 секунды остатка показываем как 5 сек
  assert.equal(formatRemaining(4200), '5 сек');
});

test('newyear-countdown: prepareCountdownTemplate находит метку Discord и рендерит остаток', () => {
  const raw = `**До Нового года осталось:** <t:${NEW_YEAR_EPOCH}:R>\n\nтекст`;
  const prepared = prepareCountdownTemplate(raw);
  assert.equal(prepared.ok, true);
  assert.ok(!prepared.template.includes('<t:'));
  const rendered = renderCountdown(prepared.template, 3600000);
  assert.equal(rendered, '**До Нового года осталось:** 1 ч 00 мин 00 сек\n\nтекст');
  const rendered2 = renderCountdown(prepared.template, 65000);
  assert.equal(rendered2, '**До Нового года осталось:** 1 мин 05 сек\n\nтекст');
});

test('newyear-countdown: узнаёт уже отформатированный числовой остаток после перезапуска', () => {
  const edited = '## Заголовок\n\n**До Нового года осталось:** 20 ч 59 мин 42 сек\n\nдалее';
  const prepared = prepareCountdownTemplate(edited);
  assert.equal(prepared.ok, true);
  assert.ok(!prepared.template.includes('20 ч'));
  assert.equal(
    renderCountdown(prepared.template, 3600000),
    '## Заголовок\n\n**До Нового года осталось:** 1 ч 00 мин 00 сек\n\nдалее',
  );
});

test('newyear-countdown: в конце таймера сообщение заменяется на «С Новым годом, товарищи!»', () => {
  assert.equal(NEW_YEAR_GREETING_TITLE, 'С Новым годом, товарищи!');
  assert.ok(GREETING.includes('С Новым годом, товарищи!'));
  assert.ok(!/Лидера|поздравление/i.test(GREETING));
});

test('newyear-countdown: prepareCountdownTemplate без метки не падает', () => {
  const prepared = prepareCountdownTemplate('## С Новым годом!');
  assert.equal(prepared.ok, false);
  assert.equal(prepared.template, '## С Новым годом!');
  assert.equal(prepareCountdownTemplate(undefined).ok, false);
});

test('newyear-countdown: buildEditedComponents меняет первый текст и сохраняет медиа и оформление', () => {
  const messageComponents = [
    {
      type: 17,
      accent_color: 0xc81e2b,
      components: [
        {
          type: 12,
          items: [
            {
              media: {
                url: 'https://cdn.discordapp.com/attachments/1/2/top-garland.png',
                proxy_url: 'https://media.discordapp.net/x.png',
                width: 1200,
                height: 120,
              },
              description: 'Гирлянда',
            },
          ],
        },
        { type: 10, content: 'СТАРЫЙ ТЕКСТ с таймером' },
        { type: 14, divider: true, spacing: 1 },
        { type: 10, content: 'второй текст' },
        {
          type: 1,
          components: [{ type: 2, style: 5, label: 'Кнопка', url: 'https://example.com' }],
        },
      ],
    },
  ];
  assert.equal(findFirstTextContent(messageComponents), 'СТАРЫЙ ТЕКСТ с таймером');

  const built = buildEditedComponents(messageComponents, 'НОВЫЙ ТЕКСТ');
  assert.equal(built.replaced, true);
  const container = built.components[0];
  assert.equal(container.type, 17);
  assert.equal(container.accent_color, 0xc81e2b);
  const blocks = container.components;
  assert.equal(blocks[0].type, 12);
  assert.deepEqual(blocks[0].items[0], {
    media: { url: 'https://cdn.discordapp.com/attachments/1/2/top-garland.png' },
    description: 'Гирлянда',
  });
  assert.equal(blocks[1].content, 'НОВЫЙ ТЕКСТ');
  assert.equal(blocks[3].content, 'второй текст');
  assert.equal(blocks[4].components[0].url, 'https://example.com');
  // исходный массив не мутируется
  assert.equal(messageComponents[0].components[1].content, 'СТАРЫЙ ТЕКСТ с таймером');
});
