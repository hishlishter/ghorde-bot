import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import XLSX from 'xlsx';
import {
  applyCandidateIncrements,
  discountForPoints,
  findChdDiscount,
  normalizeNick,
  parseDiscountRows,
} from '../src/lib/chd-discounts.js';

test('chd discounts: пороги 45/90/135 и бонус МЧД', () => {
  assert.equal(discountForPoints(44), 0);
  assert.equal(discountForPoints(45), 10);
  assert.equal(discountForPoints(89), 10);
  assert.equal(discountForPoints(90), 20);
  assert.equal(discountForPoints(134), 20);
  assert.equal(discountForPoints(135), 30);
  assert.equal(discountForPoints(200), 30);
  assert.equal(discountForPoints(95, { mchd: true }), 25);
  assert.equal(discountForPoints(135, { mchd: true }), 30);
});

test('chd discounts: читает ник, очки и готовый процент', () => {
  const records = parseDiscountRows([
    ['Ник игрока', 'ЧД(18 сезон)', 'Общее', '% скидки'],
    ['Некромах', 1, 108, 25],
    ['Лэйн', 0, 135, 25],
  ]);
  assert.equal(findChdDiscount(records, 'некромах').discount, 25);
  assert.equal(findChdDiscount(records, 'Лэйн').discount, 30);
  assert.equal(findChdDiscount(records, 'нет'), null);
});

test('chd discounts: +1 к посещению и очкам, пересчёт процента', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'chd-discounts-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, 'discounts.xlsx');
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Ник игрока', 'ЧД(18 сезон)', 'Общее', '% скидки'],
    ['Почти', 0, 44, 0],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Лист1');
  XLSX.writeFile(workbook, file);

  const result = await applyCandidateIncrements(file, ['Почти', 'Новый']);
  assert.deepEqual(result, { updated: 1, added: 1 });

  const updated = XLSX.readFile(file);
  const rows = XLSX.utils.sheet_to_json(updated.Sheets[updated.SheetNames[0]], {
    header: 1,
    raw: true,
    defval: '',
  });
  assert.equal(rows[1][1], 1);
  assert.equal(rows[1][2], 45);
  assert.equal(rows[1][3], 10);
  assert.equal(rows[2][0], 'Новый');
  assert.equal(rows[2][1], 1);
  assert.equal(rows[2][2], 1);
});

test('chd discounts: старый ник перенаправляется на новый', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'chd-aliases-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, 'discounts.xlsx');
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['Ник игрока', 'ЧД(18 сезон)', 'Общее', '% скидки'],
      ['Пивасос', 1, 45, 10],
    ]),
    'Лист1',
  );
  XLSX.writeFile(workbook, file);

  const aliases = new Map([[normalizeNick('Пряничка'), normalizeNick('Пивасос')]]);
  assert.equal(findChdDiscount(parseDiscountRows([['Ник игрока', 'Общее'], ['Пивасос', 45]]), 'Пряничка', aliases).points, 45);
  assert.deepEqual(await applyCandidateIncrements(file, ['Пряничка'], aliases), {
    updated: 1,
    added: 0,
  });
});
