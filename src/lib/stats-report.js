import { load } from 'cheerio';
import { extractHtmlSections } from './stats.js';

// С 3 января 2027 года: топ-3 по известности убран, а топ по символам —
// не больше 15 человек, каждый с 400+ символами; известность в топе не учитывается.
export const NEW_STATS_SYSTEM_DATE = '2027-01-03';
export const TOP_SYMBOLS_LIMIT = 15;
export const TOP_SYMBOLS_MIN = 400;
const NEW_STATS_SYSTEM_KEY = 20270103;

export function createMemberNameResolver(guild) {
  const byName = new Map();
  for (const member of guild.members.cache.values()) {
    for (const name of [member.displayName, member.user.username, member.user.globalName]) {
      const key = String(name ?? '').trim().toLocaleLowerCase('ru-RU');
      if (key && !byName.has(key)) byName.set(key, member.id);
    }
  }
  return (name) => {
    const id = byName.get(String(name ?? '').trim().toLocaleLowerCase('ru-RU'));
    return id ? `<@${id}>` : name;
  };
}

function normalizeSpace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function parseNumber(value) {
  const number = Number(String(value ?? '').replace(/[^\d-]/g, ''));
  return Number.isFinite(number) ? number : 0;
}

function formatNumber(value) {
  const number = Number(String(value ?? '').replace(/[^\d-]/g, ''));
  if (!Number.isFinite(number)) return normalizeSpace(value) || '0';
  return number.toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
}

function reportDateKey(dateText) {
  const match = String(dateText ?? '')
    .trim()
    .match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (!day || !month || !year) return null;
  return year * 10000 + month * 100 + day;
}

export function isNewStatsSystem(report) {
  const key = reportDateKey(report?.date);
  return key !== null && key >= NEW_STATS_SYSTEM_KEY;
}

/**
 * Список топа по символам: для старых отчётов — как в источнике,
 * для отчётов с 3.01.2027 — только 400+ символов и не больше 15 человек.
 */
export function getTopSymbolsList(report) {
  const rows = Array.isArray(report?.top17) ? report.top17 : [];
  if (!isNewStatsSystem(report)) return rows;
  return rows
    .filter((item) => parseNumber(item.symbols) >= TOP_SYMBOLS_MIN)
    .slice(0, TOP_SYMBOLS_LIMIT);
}

export function sumSymbols(items) {
  return (items ?? []).reduce((sum, item) => sum + parseNumber(item.symbols), 0);
}

function tableData($, table) {
  const rows = $(table)
    .find('tr')
    .toArray()
    .map((row) =>
      $(row)
        .find('th,td')
        .toArray()
        .map((cell) => normalizeSpace($(cell).text())),
    )
    .filter((row) => row.length > 0);
  const headerIndex = rows.findIndex((row) => row.some((cell) => /Имя|Позиция|№/i.test(cell)));
  if (headerIndex < 0) return null;
  return {
    headers: rows[headerIndex],
    rows: rows.slice(headerIndex + 1).filter((row) => row.join('').trim() !== ''),
  };
}

function rowMap(headers, row) {
  const result = {};
  headers.forEach((header, index) => {
    result[header] = row[index] ?? '';
  });
  return result;
}

function findColumn(headers, re) {
  return headers.findIndex((header) => re.test(header));
}

export function parseStatsReport(content, date = new Date()) {
  const sections = extractHtmlSections(content);
  if (sections.length === 0) return null;

  const $ = load(sections.join('\n'), null, false);
  const text = normalizeSpace($.root().text());
  const tables = [];

  $('table').each((_, table) => {
    const data = tableData($, table);
    if (!data) return;
    const header = data.headers.join(' ');
    let kind = 'other';
    if (/Всего славы/i.test(header) && /Слава за неделю/i.test(header)) kind = 'candidates';
    else if (/Символы за неделю/i.test(header)) kind = 'top17';
    else if (/ГС|Верность|Последний онлайн/i.test(header)) kind = 'players';
    else if (/Известность за неделю/i.test(header) && !/Символы/i.test(header)) kind = 'top3';
    tables.push({ kind, headers: data.headers, rows: data.rows });
  });

  const candidatesTable = tables.find((table) => table.kind === 'candidates');
  const top17Table = tables.find((table) => table.kind === 'top17');
  const top3Table = tables.find((table) => table.kind === 'top3');
  const playersTable = tables.find((table) => table.kind === 'players');
  if (!candidatesTable && !top17Table && !top3Table && !playersTable) return null;

  const candidateName = findColumn(candidatesTable?.headers ?? [], /Имя/);
  const candidateCloak = findColumn(candidatesTable?.headers ?? [], /Накидка/);
  const candidateRank = findColumn(candidatesTable?.headers ?? [], /Ранг/);
  const candidateTotal = findColumn(candidatesTable?.headers ?? [], /Всего славы/);
  const candidateWeek = findColumn(candidatesTable?.headers ?? [], /Слава за неделю/);
  const candidates = (candidatesTable?.rows ?? []).map((row) => ({
    name: row[candidateName] ?? '',
    cloak: row[candidateCloak] ?? '',
    rank: row[candidateRank] ?? '',
    totalGlory: row[candidateTotal] ?? '',
    weekGlory: row[candidateWeek] ?? '',
  }));

  const topName = findColumn(top17Table?.headers ?? [], /Имя/);
  const topCloak = findColumn(top17Table?.headers ?? [], /Накидка/);
  const topSymbols = findColumn(top17Table?.headers ?? [], /Символы/);
  const topKnown = findColumn(top17Table?.headers ?? [], /Известность/);
  const top17 = (top17Table?.rows ?? []).map((row) => ({
    name: row[topName] ?? '',
    cloak: row[topCloak] ?? '',
    symbols: row[topSymbols] ?? '',
    known: row[topKnown] ?? '',
  }));

  const knownName = findColumn(top3Table?.headers ?? [], /Имя/);
  const knownValue = findColumn(top3Table?.headers ?? [], /Известность/);
  let top3 = (top3Table?.rows ?? []).map((row) => ({
    name: row[knownName] ?? '',
    known: row[knownValue] ?? '',
  }));

  const playerName = findColumn(playersTable?.headers ?? [], /Имя/);
  const playerKnown = findColumn(playersTable?.headers ?? [], /Известность за неделю/);
  const playerRank = findColumn(playersTable?.headers ?? [], /Ранг/);
  if (playersTable && playerName >= 0 && playerKnown >= 0) {
    top3 = playersTable.rows
      .filter(
        (row) =>
          playerRank < 0 ||
          !/Лидер|Казначей/i.test(String(row[playerRank] ?? '')),
      )
      .map((row) => ({
        name: row[playerName] ?? '',
        known: row[playerKnown] ?? '',
      }))
      .sort(
        (a, b) =>
          Number(String(b.known).replace(/[^\d-]/g, '')) -
          Number(String(a.known).replace(/[^\d-]/g, '')),
      )
      .slice(0, 3);
  }

  const freeMatch = text.match(/Накидок свободно[^:]*:\s*:?\s*(\d+)\s*\/\s*(\d+)/i);
  const banner1 = text.match(/Знамён 1-ого Поколения:\s*:?\s*(\d+)/i);
  const banner2 = text.match(/Знамён 2-ого Поколения:\s*:?\s*(\d+)/i);
  const banner3 = text.match(/Знамён 3-ого Поколения:\s*:?\s*(\d+)/i);
  const gloryMatch = text.match(/Набрано Славы:\s*([\d\s]+)/i);
  const candidateMatch = text.match(/Кандидатов:\s*(\d+)/i);
  const playersCount =
    playersTable?.rows.length ??
    Number(text.match(/Игроков:\s*(\d+)/i)?.[1] ?? 0);

  const top3Known = top3.reduce(
    (sum, item) => sum + Number(String(item.known).replace(/[^\d-]/g, '')),
    0,
  );
  const top17Known = top17.reduce((sum, item) => sum + parseNumber(item.known), 0);
  const top17Symbols = sumSymbols(top17);

  const report = {
    date: date
      .toLocaleDateString('ru-RU', {
        timeZone: 'Europe/Moscow',
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
      })
      .replace(/^0/, ''),
    playersCount,
    candidatesCount: Number(candidateMatch?.[1] ?? candidates.length),
    candidateGlory: Number(String(gloryMatch?.[1] ?? '0').replace(/\s/g, '')),
    top17Symbols,
    top3Known,
    top17Known,
    top3,
    candidates,
    top17,
    freeOrdinary: Number(freeMatch?.[1] ?? 0),
    freeChampion: Number(freeMatch?.[2] ?? 0),
    banner1: Number(banner1?.[1] ?? 0),
    banner2: Number(banner2?.[1] ?? 0),
    banner3: Number(banner3?.[1] ?? 0),
    tables,
  };
  // В новой системе в сводке учитываются только символы игроков из топа (400+, до 15).
  report.top17Symbols = sumSymbols(getTopSymbolsList(report));
  return report;
}

export function buildStatsReportText(report, emoji = {}, resolveName = (name) => name) {
  const redCape = emoji.redCape ?? '🎽';
  const champCape = emoji.champCape ?? '🏆';
  const banner = emoji.banner ?? '🚩';
  const newSystem = isNewStatsSystem(report);
  const topItems = getTopSymbolsList(report);
  const topSymbolsTotal = sumSymbols(topItems);
  const top3Names = (report.top3 ?? [])
    .map((item) => resolveName(item.name))
    .filter(Boolean)
    .join(', ');
  const topSummary = newSystem
    ? [`💎 Топ-15 по символам (400+): **${formatNumber(topSymbolsTotal)}**`]
    : [
        `💎 Топ-17 символов: **${formatNumber(report.top17Symbols ?? topSymbolsTotal)}**`,
        `🏆 Известность топ-3: **${formatNumber(report.top3Known)}**${
          top3Names ? ` (${top3Names})` : ''
        }`,
        `✨ Известность топ-17 по символам: **${formatNumber(report.top17Known)}**`,
      ];
  return [
    `📋 **Отчёт гильдии · ${report.date}**`,
    '',
    `👥 Игроков: **${formatNumber(report.playersCount)}** · ⚔️ Кандидатов на ЧД: **${formatNumber(
      report.candidatesCount,
    )}**`,
    `⚔️ Слава кандидатов за неделю: **${formatNumber(report.candidateGlory)}**`,
    ...topSummary,
    '',
    '🎽 **Свободные накидки и знамёна**',
    `${redCape} накидок (Обычных) — **${formatNumber(report.freeOrdinary)}**`,
    `${champCape} накидок (Чемпионских) — **${formatNumber(report.freeChampion)}**`,
    `${banner} Знамён 1-го поколения — **${formatNumber(report.banner1)}**`,
    `${banner} Знамён 2-го поколения — **${formatNumber(report.banner2)}**`,
    `${banner} Знамён 3-го поколения — **${formatNumber(report.banner3)}**`,
  ].join('\n');
}

function normalizeCloakLabel(cloak) {
  if (/Чемпи/i.test(cloak)) return 'Чемпионская';
  if (/Знамя\s*3/i.test(cloak)) return 'Знамя 3 поколения';
  if (/Обычн/i.test(cloak)) return 'Обычная';
  return cloak;
}

function cloakEmoji(cloak, emoji = {}) {
  if (/Чемпи/i.test(cloak)) return emoji.champCape ?? '🏆';
  if (/Знамя/i.test(cloak)) return emoji.t3Banner ?? '🚩';
  return emoji.redCape ?? '🎽';
}

function rankEmoji(rank) {
  if (/Лидер/i.test(rank)) return '👑';
  if (/Казначей/i.test(rank)) return '💰';
  if (/Старшина/i.test(rank)) return '🎖️';
  if (/Ветеран/i.test(rank)) return '🛡️';
  return '🎖️';
}

export function buildCandidatesText(report, emoji = {}, resolveName = (name) => name) {
  if (report.candidates.length === 0) return 'Кандидатов нет.';
  return report.candidates
    .map(
      (item, index) =>
        `${index + 1}. **${resolveName(item.name)}:**\n\u00a0\u00a0\u00a0\u00a0• ${cloakEmoji(
          item.cloak,
          emoji,
        )} ${normalizeCloakLabel(item.cloak) || '—'}, ${rankEmoji(item.rank)} ${item.rank || '—'}\n\u00a0\u00a0\u00a0\u00a0• ✨ Всего славы: **${formatNumber(
          item.totalGlory,
        )}** · ⚡ За неделю: **${formatNumber(item.weekGlory)}**`,
    )
    .join('\n');
}

export function buildTop17Text(report, emoji = {}, resolveName = (name) => name) {
  const newSystem = isNewStatsSystem(report);
  const items = getTopSymbolsList(report);
  if (items.length === 0) {
    return newSystem ? 'Нет игроков с 400+ символами.' : 'Нет данных.';
  }
  return items
    .map((item, index) => {
      const stats = [`💎 Символов: **${formatNumber(item.symbols)}**`];
      if (!newSystem) stats.push(`✨ Известности: **${formatNumber(item.known)}**`);
      return `${index + 1}. **${resolveName(item.name)}:**\n\u00a0\u00a0\u00a0\u00a0• ${cloakEmoji(
        item.cloak,
        emoji,
      )} ${normalizeCloakLabel(item.cloak) || '—'}\n\u00a0\u00a0\u00a0\u00a0• ${stats.join(' · ')}`;
    })
    .join('\n');
}

export function searchStatsReport(report, query, limit = 20) {
  const needle = String(query ?? '').trim().toLocaleLowerCase('ru-RU');
  if (!needle) return '';
  const lines = [];

  for (const table of report.tables) {
    for (const row of table.rows) {
      if (!row.some((cell) => cell.toLocaleLowerCase('ru-RU').includes(needle))) continue;
      lines.push(`**${table.headers[0] ?? 'Таблица'}**`);
      table.headers.forEach((header, index) => {
        if (row[index]) lines.push(`${header}: ${row[index]}`);
      });
      lines.push('');
      if (lines.length >= limit * 6) break;
    }
    if (lines.length >= limit * 6) break;
  }

  return lines.join('\n').trim();
}
