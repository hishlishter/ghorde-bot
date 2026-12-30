import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCandidatesText,
  buildStatsReportText,
  buildTop17Text,
  createMemberNameResolver,
  getTopSymbolsList,
  isNewStatsSystem,
  parseStatsReport,
  searchStatsReport,
} from '../src/lib/stats-report.js';
import { buildStatsReportComponents } from '../src/lib/stats-report-ui.js';

const content = `[parsehtml]
<b>Накидок свободно (обычных/чемпионских):</b>: 25 / 56<br>
<b>Знамён 1-ого Поколения: </b>: 0<br>
<b>Знамён 2-ого Поколения: </b>: 0<br>
<b>Знамён 3-ого Поколения: </b>: 18<br>
<table><thead><tr><th>№</th><th>Имя</th><th>Накидка</th><th>Ранг</th><th>Всего славы</th><th>Слава за неделю</th></tr></thead><tbody>
<tr><td>1</td><td>Библия</td><td>Знамя 3 поколения</td><td>Старшина</td><td>4711</td><td>552</td></tr>
</tbody></table>
<b>Набрано Славы:</b> 10546<br><b>Кандидатов:</b> 24<br>
<table><thead><tr><th>Позиция</th><th>Имя</th><th>Накидка персонажа</th><th>Баланс</th><th>Известность за неделю</th></tr></thead><tbody>
<tr><td>1</td><td>АсамиСато</td><td>Обычная</td><td>200000</td><td>4436788</td></tr>
<tr><td>2</td><td>Потёмкин</td><td>Знамя 3 поколения</td><td>0</td><td>3484651</td></tr>
<tr><td>3</td><td>Тодд</td><td>Знамя 3 поколения</td><td>50000</td><td>3384193</td></tr>
</tbody></table>
<table><thead><tr><th>Позиция</th><th>Имя</th><th>Накидка персонажа</th><th>Символы за неделю</th><th>Известность за неделю</th></tr></thead><tbody>
<tr><td>1</td><td>Кэрифул</td><td>Чемпионская</td><td>438</td><td>1898913</td></tr>
<tr><td>2</td><td>Рокнеир</td><td>Чемпионская</td><td>398</td><td>1458647</td></tr>
</tbody></table>
<table><thead><tr><th>№</th><th>Имя</th><th>Ранг</th><th>ГС</th><th>Накидка</th><th>Известность общий</th><th>Известность за месяц</th><th>Известность за неделю</th><th>Слава общая</th><th>Слава за неделю</th><th>Баланс</th><th>Верность</th><th>Последний онлайн</th></tr></thead><tbody>
<tr><td>1</td><td>Ова</td><td>Казначей</td><td>32706,7</td><td>Знамя 3 поколения</td><td>263041635</td><td>13410025</td><td>131520818</td><td>190248</td><td>0</td><td>666</td><td>99</td><td>6.12.2026</td></tr>
<tr><td>2</td><td>Мордоворот</td><td>Лидер</td><td>0</td><td>Знамя 3 поколения</td><td>80516723</td><td>6375063</td><td>0</td><td>75909</td><td>550</td><td>1</td><td>99</td><td>6.12.2026</td></tr>
<tr><td>3</td><td>Кэрифул</td><td>Ветеран</td><td>0</td><td>Чемпионская</td><td>1000000</td><td>100000</td><td>500000</td><td>5000</td><td>100</td><td>0</td><td>99</td><td>6.12.2026</td></tr>
</tbody></table>
[/parsehtml]`;

test('stats report: разбирает отчёт и списки', () => {
  const report = parseStatsReport(content, new Date('2026-12-06T10:00:00Z'));
  assert.equal(report.date, '6.12.2026');
  assert.equal(report.playersCount, 3);
  assert.equal(report.candidatesCount, 24);
  assert.equal(report.candidateGlory, 10546);
  assert.equal(report.top17Symbols, 836);
  assert.equal(report.top3Known, 500000);
  assert.deepEqual(report.top3.map((item) => item.name), ['Кэрифул']);
  assert.equal(report.freeOrdinary, 25);
  assert.equal(report.freeChampion, 56);
  assert.equal(report.banner3, 18);
  assert.equal(isNewStatsSystem(report), false);
  const text = buildStatsReportText(report);
  assert.match(text, /Игроков: \*\*3\*\*/);
  assert.match(text, /Кандидатов на ЧД: \*\*24\*\*/);
  assert.match(text, /Топ-17 символов: \*\*836\*\*/);
  assert.match(text, /Известность топ-3: \*\*500 000\*\* \(Кэрифул\)/);
  assert.match(text, /Известность топ-17 по символам: \*\*3 357 560\*\*/);
  assert.doesNotMatch(text, /Топ-15/);
  assert.match(buildCandidatesText(report), /Библия/);
  assert.match(buildCandidatesText(report), /\u00a0\u00a0\u00a0\u00a0•/);
  assert.match(buildCandidatesText(report), /🎖️ Старшина/);
  assert.match(buildCandidatesText(report), /✨ Всего славы/);
  assert.match(
    buildCandidatesText(report, {
      redCape: '<:RedCape:1>',
      champCape: '<:ChampCape:2>',
      t3Banner: '<:T3Banner:3>',
    }),
    /<:T3Banner:3>/,
  );
  assert.match(buildTop17Text(report), /Кэрифул/);
  assert.match(buildTop17Text(report), /✨ Известности/);
  assert.match(searchStatsReport(report, 'Мордоворот'), /Мордоворот/);

  const resolver = createMemberNameResolver({
    members: {
      cache: new Map([
        ['1', { id: '1', displayName: 'Библия', user: { username: 'bible', globalName: null } }],
      ]),
    },
  });
  assert.equal(resolver('библия'), '<@1>');
  assert.match(buildCandidatesText(report, {}, resolver), /<@1>/);

  const typoReport = {
    ...report,
    candidates: [
      {
        name: 'Милка',
        cloak: 'Чемпиионская',
        rank: 'Старшина',
        totalGlory: 1,
        weekGlory: 1,
      },
    ],
  };
  const typoText = buildCandidatesText(typoReport, {
    redCape: '<:RedCape:1>',
    champCape: '<:ChampCape:2>',
    t3Banner: '<:T3Banner:3>',
  });
  assert.match(typoText, /Чемпионская/);
  assert.match(typoText, /<:ChampCape:2>/);
  assert.doesNotMatch(typoText, /<:RedCape:1>/);
});

function newSystemContent() {
  // 16 строк с 400+ символами (16-я не должна попасть из-за лимита 15)
  // и 2 строки ниже порога 400.
  const topRows = Array.from({ length: 18 }, (_, index) => {
    const symbols = index < 16 ? 1000 - index * 25 : index === 16 ? 399 : 200;
    return `<tr><td>${index + 1}</td><td>Игрок ${index + 1}</td><td>Чемпионская</td><td>${symbols}</td><td>${5000 - index}</td></tr>`;
  }).join('');
  return `[parsehtml]
<b>Накидок свободно (обычных/чемпионских):</b>: 12 / 24<br>
<b>Знамён 1-ого Поколения: </b>: 0<br>
<b>Знамён 2-ого Поколения: </b>: 0<br>
<b>Знамён 3-ого Поколения: </b>: 23<br>
<table><thead><tr><th>№</th><th>Имя</th><th>Накидка</th><th>Ранг</th><th>Всего славы</th><th>Слава за неделю</th></tr></thead><tbody>
<tr><td>1</td><td>Библия</td><td>Знамя 3 поколения</td><td>Старшина</td><td>5161</td><td>450</td></tr>
</tbody></table>
<b>Набрано Славы:</b> 11224<br><b>Кандидатов:</b> 24<br>
<table><thead><tr><th>Позиция</th><th>Имя</th><th>Накидка персонажа</th><th>Символы за неделю</th><th>Известность за неделю</th></tr></thead><tbody>
${topRows}
</tbody></table>
<table><thead><tr><th>№</th><th>Имя</th><th>Ранг</th><th>ГС</th><th>Накидка</th><th>Известность за неделю</th><th>Последний онлайн</th></tr></thead><tbody>
<tr><td>1</td><td>Потёмкин</td><td>Ветеран</td><td>20000</td><td>Знамя 3 поколения</td><td>1823714</td><td>3.1.2027</td></tr>
<tr><td>2</td><td>Дезза</td><td>Ветеран</td><td>19000</td><td>Чемпионская</td><td>1418522</td><td>3.1.2027</td></tr>
</tbody></table>
[/parsehtml]`;
}

test('stats report: с 3.01.2027 топ-15 по символам (400+) без топ-3 по известности', () => {
  const report = parseStatsReport(newSystemContent(), new Date('2027-01-03T10:00:00Z'));
  assert.equal(report.date, '3.01.2027');
  assert.equal(isNewStatsSystem(report), true);
  // В снимке остаются все исходные строки, но для сводки берутся только 15 игроков с 400+.
  assert.equal(report.top17.length, 18);
  const top = getTopSymbolsList(report);
  assert.equal(top.length, 15);
  assert.equal(top[0].name, 'Игрок 1');
  assert.equal(top[14].name, 'Игрок 15');
  assert.equal(report.top17Symbols, 12375);
  assert.equal(report.top3.length, 2);

  const text = buildStatsReportText(report);
  assert.match(text, /💎 Топ-15 по символам \(400\+\): \*\*12 375\*\*/);
  assert.doesNotMatch(text, /Топ-17/);
  assert.doesNotMatch(text, /топ-3/i);
  assert.doesNotMatch(text, /Известность/);

  const list = buildTop17Text(report);
  assert.equal((list.match(/^\d+\. /gm) ?? []).length, 15);
  assert.match(list, /1\. \*\*Игрок 1:\*\*/);
  assert.match(list, /15\. \*\*Игрок 15:\*\*/);
  assert.doesNotMatch(list, /Игрок 16/);
  assert.doesNotMatch(list, /Игрок 17/);
  assert.doesNotMatch(list, /Игрок 18/);
  assert.doesNotMatch(list, /Известности/);

  const newButtons = buildStatsReportComponents('123', { newSystem: true })[0].toJSON().components;
  assert.equal(newButtons[1].label, 'Топ-15 по символам (400+)');
  const oldButtons = buildStatsReportComponents('123')[0].toJSON().components;
  assert.equal(oldButtons[1].label, 'Топ-17 по символам/известности');
});

test('stats report: в новой системе без игроков с 400+ символами список пуст и понятен', () => {
  const report = parseStatsReport(
    `[parsehtml]
<table><thead><tr><th>Позиция</th><th>Имя</th><th>Накидка персонажа</th><th>Символы за неделю</th><th>Известность за неделю</th></tr></thead><tbody>
<tr><td>1</td><td>Слабый</td><td>Обычная</td><td>399</td><td>999999</td></tr>
</tbody></table>
[/parsehtml]`,
    new Date('2027-01-10T10:00:00Z'),
  );
  assert.equal(getTopSymbolsList(report).length, 0);
  assert.equal(buildTop17Text(report), 'Нет игроков с 400+ символами.');
  assert.match(buildStatsReportText(report), /💎 Топ-15 по символам \(400\+\): \*\*0\*\*/);
});
