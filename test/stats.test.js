import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractHtmlSections,
  findStatsRows,
  splitDominionSections,
  splitTallSection,
  tablesToText,
} from '../src/lib/stats.js';

test('stats: извлекает несколько HTML-блоков аддона', () => {
  const content = [
    '[parsehtml]<b>Сводка</b><table><tr><td>1</td></tr></table>[/parsehtml]',
    'текст',
    '[SPOILER][parsehtml]<table><tr><td>2</td></tr></table>[/parsehtml][/SPOILER]',
  ].join('\n');

  const sections = extractHtmlSections(content);
  assert.equal(sections.length, 2);
  assert.match(sections[0], /Сводка/);
  assert.match(sections[1], /<table/);
});

test('stats: игнорирует сообщение без таблицы', () => {
  assert.deepEqual(extractHtmlSections('просто текст [parsehtml]<b>без таблицы</b>[/parsehtml]'), []);
});

test('stats: оборачивает сырые tr/td без table', () => {
  const sections = extractHtmlSections(
    '<tr><td>1</td><td>Толик</td></tr><tr><td>2</td><td>Библия</td></tr>',
  );
  assert.equal(sections.length, 1);
  assert.match(sections[0], /^<table><tbody>/);
  assert.match(sections[0], /Толик/);
});

test('stats: длинная таблица режется построчно по 50 человек', () => {
  const headers = Array.from({ length: 13 }, (_, index) => `<th>К${index + 1}</th>`).join('');
  const rows = Array.from(
    { length: 120 },
    (_, row) =>
      `<tr>${Array.from({ length: 13 }, (_, column) => `<td>${row}-${column}</td>`).join('')}</tr>`,
  ).join('');
  const parts = splitTallSection(
    `<b>Сводка</b><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>`,
  );

  assert.equal(parts.length, 3);
  assert.match(parts[0], /Сводка/);
  assert.equal((parts[0].match(/<th>/g) ?? []).length, 13);
  assert.equal((parts[0].match(/<tr>/g) ?? []).length, 51);
  assert.equal((parts[1].match(/<tr>/g) ?? []).length, 51);
  assert.equal((parts[2].match(/<tr>/g) ?? []).length, 21);
  assert.ok(!parts[1].includes('Сводка'));
});

test('stats: доминион делится на ЧД и ОД', () => {
  const table = (label) =>
    `[parsehtml]<table><thead><tr><th>${label}</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>[/parsehtml]`;
  const content = `${table('ЧД очки за бой')}${table('ЧД очки за бой')}Обычный доминион${table('ОД очки за бой')}`;

  const { champion, ordinary } = splitDominionSections(content);
  assert.equal(champion.length, 2);
  assert.equal(ordinary.length, 1);
  assert.match(champion[0], /ЧД/);
  assert.match(ordinary[0], /ОД/);
});

test('stats: поиск строки по нику сохраняет заголовок', () => {
  const content = '[parsehtml]<table><thead><tr><th>Имя</th><th>Баланс</th></tr></thead><tbody><tr><td>Толик</td><td>100</td></tr><tr><td>Микаса</td><td>200</td></tr></tbody></table>[/parsehtml]';
  const found = findStatsRows(content, 'микас');
  assert.match(found.html, /<th>Имя<\/th>/);
  assert.match(found.html, /Микаса/);
  assert.doesNotMatch(found.html, /Толик/);
  assert.equal(findStatsRows(content, 'нет такого').html, '');
});

test('stats: старая таблица превращается в текст и режется на части', () => {
  const header = '<tr><th>Имя</th><th>Баланс</th></tr>';
  const rows = Array.from(
    { length: 300 },
    (_, index) => `<tr><td>Игрок${index}</td><td>${'x'.repeat(40)}</td></tr>`,
  ).join('');
  const content = `[parsehtml]<h2>Сводка</h2><table>${header}${rows}</table>[/parsehtml]`;
  const chunks = tablesToText(extractHtmlSections(content));

  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) assert.ok(chunk.length <= 3900);
  assert.match(chunks[0], /\*\*Сводка\*\*/);
  assert.match(chunks[0], /Имя \| Баланс/);
  assert.match(chunks.join('\n'), /Игрок0/);
  assert.match(chunks.join('\n'), /Игрок299/);

  const found = findStatsRows(content, 'игрок42');
  assert.match(tablesToText([found.html]).join('\n'), /Игрок42/);
});
