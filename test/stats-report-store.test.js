import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { StatsReportStore } from '../src/lib/stats-report-store.js';

async function setup(t, options) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-stats-reports-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'stats-reports.json');
  return { directory, file, store: await StatsReportStore.open(file, options) };
}

function sampleReport(name = 'Ова') {
  return {
    date: '20.12.2026',
    playersCount: 2,
    candidatesCount: 1,
    candidateGlory: 449,
    top17Symbols: 838,
    top3Known: 268838,
    top17Known: 268838,
    top3: [{ name, known: '268838' }],
    candidates: [
      { name, cloak: 'Знамя 3 поколения', rank: 'Казначей', totalGlory: '191115', weekGlory: '449' },
    ],
    top17: [{ name, cloak: 'Знамя 3 поколения', symbols: '838', known: '268838' }],
    freeOrdinary: 26,
    freeChampion: 52,
    banner1: 0,
    banner2: 0,
    banner3: 24,
    tables: [
      {
        kind: 'players',
        headers: ['№', 'Имя', 'Ранг', 'Известность за неделю'],
        rows: [['1', name, 'Казначей', '268838']],
      },
    ],
  };
}

test('stats report store: снимок читается после перезапуска без исходного сообщения', async (t) => {
  const { file, store } = await setup(t);
  const report = sampleReport();
  const result = await store.save('111111111111111111', report, {
    savedAt: new Date('2026-12-20T19:10:01.000Z'),
  });
  assert.deepEqual(result, { savedAt: '2026-12-20T19:10:01.000Z' });
  assert.equal(store.has('111111111111111111'), true);
  assert.deepEqual(store.get('111111111111111111'), report);

  const copy = store.get('111111111111111111');
  copy.playersCount = 999;
  copy.candidates[0].name = 'Изменено';
  assert.equal(store.get('111111111111111111').playersCount, 2);
  assert.equal(store.get('111111111111111111').candidates[0].name, 'Ова');

  const reopened = await StatsReportStore.open(file);
  assert.deepEqual(reopened.get('111111111111111111'), report);
  assert.equal(reopened.get('222222222222222222'), null);
  assert.equal(reopened.has(''), false);

  const persisted = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(persisted.version, 1);
  assert.equal(persisted.reports['111111111111111111'].savedAt, '2026-12-20T19:10:01.000Z');
});

test('stats report store: обновляет снимок и хранит только последние отчёты', async (t) => {
  const { file, store } = await setup(t, { maxReports: 2 });
  const at = (iso) => ({ savedAt: new Date(iso) });
  await store.save('1', sampleReport('Первый'), at('2026-12-20T10:00:00Z'));
  await store.save('2', sampleReport('Второй'), at('2026-12-20T11:00:00Z'));
  await store.save('3', sampleReport('Третий'), at('2026-12-20T12:00:00Z'));
  assert.equal(store.get('1'), null);
  assert.equal(store.get('2').top3[0].name, 'Второй');
  assert.equal(store.get('3').top3[0].name, 'Третий');

  await store.save('2', sampleReport('Второй обновлённый'), at('2026-12-20T13:00:00Z'));
  await store.save('4', sampleReport('Четвёртый'), at('2026-12-20T14:00:00Z'));
  assert.equal(store.get('3'), null);
  assert.equal(store.get('2').top3[0].name, 'Второй обновлённый');
  assert.equal(store.get('4').top3[0].name, 'Четвёртый');

  const reopened = await StatsReportStore.open(file, { maxReports: 2 });
  assert.deepEqual(Object.keys(reopened.get('2')).length > 0, true);
  assert.equal(reopened.get('3'), null);
});

test('stats report store: конкурентные сохранения не теряют записи', async (t) => {
  const { file, store } = await setup(t);
  await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      store.save(String(index + 1), sampleReport(`Игрок ${index + 1}`)),
    ),
  );
  const reopened = await StatsReportStore.open(file);
  for (let index = 1; index <= 10; index += 1) {
    assert.equal(reopened.get(String(index)).top3[0].name, `Игрок ${index}`);
  }
});

test('stats report store: flush дожидается записи очереди на диск', async (t) => {
  const { file, store } = await setup(t);
  const first = store.save('flush-1', sampleReport('Ова'));
  const second = store.save('flush-2', sampleReport('Мордоворот'));

  await store.flush();

  const persisted = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(persisted.reports['flush-1']);
  assert.ok(persisted.reports['flush-2']);
  await Promise.all([first, second]);
});

test('stats report store: отклоняет повреждённый файл и пустой ID', async (t) => {
  const { file, store } = await setup(t);
  await writeFile(file, JSON.stringify({ version: 99, reports: {} }), 'utf8');
  await assert.rejects(() => StatsReportStore.open(file), /версия/);
  await assert.rejects(() => store.save('', sampleReport()), /ID/);
  await assert.rejects(() => store.save('1', null), /данных статистики/);
});
