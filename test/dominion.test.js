import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DominionStore } from '../src/lib/dominion-store.js';
import { parseDominionReport } from '../src/lib/dominion-parser.js';

test('dominion parser: разбирает ЧД и ОД и определяет победителя', () => {
  const content = `[parsehtml]<table><thead><tr><th>ЧД очки за бой</th><th>Победители</th><th>Проигравшие</th><th>Счет</th><th>Время</th></tr></thead><tbody>
  <tr><td>1</td><td><b>Золотая Орда(Тоскливость)</b></td><td>Абсолют(ГАГА)</td><td>600 - 400</td><td>20:12</td></tr>
  <tr><td>0</td><td>Абсолют(Хасик)</td><td><b>Золотая Орда(Некромах)</b></td><td>694 - 608</td><td>20:12</td></tr>
  </tbody></table>[/parsehtml]ОБЫЧНЫЙ ДОМИНИОН[parsehtml]<table><thead><tr><th>№</th><th>Победители</th><th>Проигравшие</th><th>Счет</th><th>Время</th></tr></thead><tbody>
  <tr><td>1</td><td><b>Золотая Орда(Куна)</b></td><td>Абсолют(ГачиБоец)</td><td>1000 - 0</td><td>21:09</td></tr>
  </tbody></table>[/parsehtml]`;
  const report = parseDominionReport(content, 'msg-1');
  assert.equal(report.champion.length, 2);
  assert.equal(report.champion[0].leader, 'Тоскливость');
  assert.equal(report.champion[0].won, true);
  assert.equal(report.champion[0].scoreFor, 600);
  assert.equal(report.champion[1].leader, 'Некромах');
  assert.equal(report.champion[1].won, false);
  assert.equal(report.champion[1].scoreAgainst, 694);
  assert.equal(report.ordinary.length, 1);
});

test('dominion parser: убирает повторяющиеся бои', () => {
  const row = '<tr><td>1</td><td><b>Золотая Орда(Тоскливость)</b></td><td>Абсолют(ГАГА)</td><td>600 - 400</td><td>20:12</td></tr>';
  const content = `[parsehtml]<table><thead><tr><th>ЧД очки за бой</th><th>Победители</th><th>Проигравшие</th><th>Счет</th><th>Время</th></tr></thead><tbody>${row}${row}</tbody></table>[/parsehtml]`;
  const report = parseDominionReport(content, 'msg-dup');
  assert.equal(report.champion.length, 1);
});

test('dominion store: оценки, топ и сброс после 4 ЧД', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dominion-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const store = await DominionStore.open(path.join(dir, 'dominion.json'));
  const make = (id, leader, won) => ({
    id,
    sourceMessageId: 'm',
    type: 'champion',
    leader,
    opponent: 'X (Y)',
    won,
    scoreFor: won ? 1000 : 0,
    scoreAgainst: won ? 0 : 1000,
    time: '20:00',
    gamePoints: 0,
    rating: null,
    ratedBy: null,
    ratedAt: null,
  });
  await store.addBattles([make('m:champion:0', 'Тоскливость', true), make('m:champion:1', 'Доллар', false)], { cdAdvance: 2 });
  assert.equal(store.getMeta().cdCount, 2);
  await store.setRating('m:champion:0', 3, 'officer');
  assert.equal(store.getTop()[0].points, 3);
  await assert.rejects(store.setRating('m:champion:0', 1, 'officer'), (error) => error.code === 'ALREADY_RATED');
  await store.addBattles([make('m2:champion:0', 'Доллар', true)], { cdAdvance: 1 });
  await store.addBattles([make('m3:champion:0', 'Некромах', true)], { cdAdvance: 1 });
  await store.addBattles([make('m4:champion:0', 'Ова', true)], { cdAdvance: 1 });
  assert.equal(store.getMeta().cycleNumber, 2);
  assert.equal(store.getMeta().cdCount, 1);
  assert.equal(store.getCurrentBattles().length, 1);
});
