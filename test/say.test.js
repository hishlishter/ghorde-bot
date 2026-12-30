import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSayCommand, buildSayPayload } from '../src/lib/say-command.js';

test('say: команда содержит канал, текст, embed и упоминания', () => {
  const data = buildSayCommand().toJSON();
  assert.equal(data.name, 'say');
  const names = data.options.map((option) => option.name);
  assert.deepEqual(names, ['channel', 'text', 'embed', 'title', 'mentions']);
  assert.equal(data.options.find((option) => option.name === 'channel').required, true);
  assert.equal(data.options.find((option) => option.name === 'text').required, true);
});

test('say: обычное сообщение без упоминаний', () => {
  const payload = buildSayPayload({ text: 'Привет' });
  assert.equal(payload.content, 'Привет');
  assert.deepEqual(payload.allowedMentions, { parse: [] });
  assert.equal(payload.embeds, undefined);
});

test('say: embed с заголовком и разрешёнными упоминаниями', () => {
  const payload = buildSayPayload({
    text: 'Текст',
    embed: true,
    title: 'Заголовок',
    allowMentions: true,
  });
  const embed = payload.embeds[0].toJSON();
  assert.equal(embed.title, 'Заголовок');
  assert.equal(embed.description, 'Текст');
  assert.equal(embed.timestamp, undefined);
  assert.deepEqual(payload.allowedMentions, { parse: ['users', 'roles', 'everyone'] });
});

test('say: \\n превращается в перенос строки', () => {
  const payload = buildSayPayload({
    text: 'Первая\\nВторая',
    embed: true,
    title: 'Заголовок',
  });
  assert.equal(payload.embeds[0].toJSON().description, 'Первая\nВторая');
});
