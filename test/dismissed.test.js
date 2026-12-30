import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DismissedStore } from '../src/lib/dismissed-store.js';
import {
  buildDismissedListEmbed,
  buildDismissedSearchEmbed,
  formatBalance,
  parseWarned,
} from '../src/lib/dismissed-ui.js';

async function setup(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dismissed-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return DismissedStore.open(path.join(dir, 'dismissed.json'));
}

test('dismissed store: добавляет, сортирует и ищет по нику', async (t) => {
  const store = await setup(t);
  await store.add({
    nick: 'Полуночный',
    reason: 'Слак',
    warned: false,
    balance: '-800000',
    comment: '-',
  });
  await store.add({
    nick: 'Нонкич',
    reason: 'Не приходил',
    warned: true,
    balance: '0',
    comment: 'тест',
  });

  assert.equal(store.list().length, 2);
  assert.equal(store.search('нон').length, 1);
  assert.equal(store.search('ПОЛУНОЧ').length, 1);
  assert.equal(store.search('нет такого').length, 0);
});

test('dismissed ui: список и поиск содержат данные', () => {
  const record = {
    nick: 'Полуночный',
    reason: 'Слак',
    warned: false,
    balance: '-800000',
    comment: '-',
    dismissedAt: '2026-12-06T10:00:00.000Z',
  };
  const listEmbed = buildDismissedListEmbed([record]).toJSON();
  assert.equal(listEmbed.title, '🗂️ Отчисленные игроки');
  assert.match(listEmbed.description, /Всего:\*\* 1/);
  assert.match(listEmbed.description, /Страница:\*\* 1 из 1/);
  assert.match(listEmbed.description, /\*\*1\. Полуночный\*\* — Слак/);
  assert.match(listEmbed.description, /Предупреждал: нет/);
  assert.match(listEmbed.description, /800 000/);
  assert.match(listEmbed.description, /06\.12\.2026/);
  assert.doesNotMatch(listEmbed.description, /💬/);

  const withComment = buildDismissedListEmbed([
    { ...record, comment: 'ушёл сам' },
  ]).toJSON();
  assert.match(withComment.description, /> 💬 ушёл сам/);

  const emptyEmbed = buildDismissedListEmbed([]).toJSON();
  assert.match(emptyEmbed.description, /Пока в списке никого нет/);

  const embed = buildDismissedSearchEmbed('Полуночный', [record]).toJSON();
  assert.equal(embed.title, '🔎 Поиск: Полуночный');
  assert.match(embed.description, /Найдено:\*\* 1/);
  assert.match(embed.description, /\*\*1\. Полуночный\*\* — Слак/);
  assert.match(embed.description, /800 000/);
});

test('dismissed ui: длинные записи обрезаются под лимиты embed', () => {
  const records = Array.from({ length: 12 }, (_, index) => ({
    nick: `Игрок${index} ${'очень длинный ник '.repeat(20)}`,
    reason: 'очень длинная причина '.repeat(30),
    warned: true,
    balance: '-800000',
    comment: 'очень длинный комментарий '.repeat(40),
    dismissedAt: '2026-12-06T10:00:00.000Z',
  }));

  const first = buildDismissedListEmbed(records, 0).toJSON();
  assert.match(first.description, /Страница:\*\* 1 из 2/);
  assert.match(first.description, /\*\*1\. /);
  assert.match(first.description, /\*\*8\. /);
  assert.doesNotMatch(first.description, /\*\*9\. /);
  assert.ok(first.description.length <= 4096);

  const second = buildDismissedListEmbed(records, 1).toJSON();
  assert.match(second.description, /Страница:\*\* 2 из 2/);
  assert.match(second.description, /\*\*9\. /);
  assert.match(second.description, /\*\*12\. /);
});

test('dismissed: баланс и предупреждение', () => {
  assert.equal(formatBalance('-800000'), '-800 000');
  assert.equal(parseWarned('да'), true);
  assert.equal(parseWarned('нет'), false);
});
