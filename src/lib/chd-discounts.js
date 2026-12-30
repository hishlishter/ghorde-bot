import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import XLSX from 'xlsx';

export const CHD_DISCOUNT_TIERS = [
  { points: 135, percent: 30 },
  { points: 90, percent: 20 },
  { points: 45, percent: 10 },
];
export const CHD_MCHD_BONUS = 5;
export const CHD_MAX_DISCOUNT = 30;

export function discountForPoints(points, { mchd = false } = {}) {
  const value = Number(points);
  if (!Number.isFinite(value)) return 0;
  const base =
    CHD_DISCOUNT_TIERS.find((tier) => value >= tier.points)?.percent ?? 0;
  return Math.min(CHD_MAX_DISCOUNT, base + (mchd ? CHD_MCHD_BONUS : 0));
}

function headerIndex(headers, pattern) {
  return headers.findIndex((header) => pattern.test(String(header)));
}

function isTruthy(value) {
  if (value === true || value === 1) return true;
  return /^(1|да|yes|true|мчд|mchd)$/i.test(String(value ?? '').trim());
}

export function parseDiscountRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return new Map();
  const headers = rows[0].map((cell) => String(cell ?? '').trim());
  const nickIndex = headerIndex(headers, /ник|имя/i);
  const pointsIndex = headerIndex(headers, /общее|очк/i);
  const visitsIndex = headerIndex(headers, /чд.*сезон|посещ/i);
  const mchdIndex = headerIndex(headers, /мчд|mchd/i);
  const discountIndex = headerIndex(headers, /%/);
  if (nickIndex < 0 || pointsIndex < 0) return new Map();

  const result = new Map();
  for (const row of rows.slice(1)) {
    const nick = String(row[nickIndex] ?? '').trim();
    if (!nick) continue;
    const points = Number(String(row[pointsIndex] ?? '').replace(',', '.'));
    const visits = Number(String(row[visitsIndex] ?? '0').replace(',', '.'));
    const mchd = mchdIndex >= 0 ? isTruthy(row[mchdIndex]) : false;
    const fileDiscount = Number(String(row[discountIndex] ?? '').replace(',', '.'));
    const discount = Number.isFinite(fileDiscount)
      ? Math.max(0, Math.min(CHD_MAX_DISCOUNT, Math.max(fileDiscount, discountForPoints(points, { mchd }))))
      : discountForPoints(points, { mchd });
    result.set(normalizeNick(nick), {
      nick,
      points: Number.isFinite(points) ? points : 0,
      visits: Number.isFinite(visits) ? visits : 0,
      mchd,
      discount,
    });
  }
  return result;
}

export function normalizeNick(nick) {
  return String(nick ?? '')
    .trim()
    .toLocaleLowerCase('ru-RU')
    .replace(/[.\s]+$/g, '')
    .replace(/[aeyopcxkmtbh]/g, (letter) => {
      const map = {
        a: 'а',
        e: 'е',
        y: 'у',
        o: 'о',
        p: 'р',
        c: 'с',
        x: 'х',
        k: 'к',
        m: 'м',
        t: 'т',
        b: 'ь',
        h: 'н',
      };
      return map[letter] ?? letter;
    });
}

let cache = { filePath: null, mtimeMs: 0, records: new Map() };

export async function loadChdDiscounts(filePath = 'ПосещениеЧД.xlsx') {
  const resolved = path.resolve(filePath);
  try {
    const info = await stat(resolved);
    if (cache.filePath === resolved && cache.mtimeMs === info.mtimeMs) {
      return cache.records;
    }
    const workbook = XLSX.readFile(resolved);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
    const records = parseDiscountRows(rows);
    cache = { filePath: resolved, mtimeMs: info.mtimeMs, records };
    return records;
  } catch {
    return new Map();
  }
}

export function findChdDiscount(records, nick, aliases = new Map()) {
  if (!records || !nick) return null;
  return records.get(resolveChdNick(aliases, nick)) ?? null;
}

export async function loadChdNickAliases(filePath = 'data/chd-nick-aliases.json') {
  try {
    const data = JSON.parse(await readFile(path.resolve(filePath), 'utf8'));
    const aliases = new Map();
    for (const [oldNick, newNick] of Object.entries(data.aliases ?? {})) {
      aliases.set(normalizeNick(oldNick), normalizeNick(newNick));
    }
    return aliases;
  } catch {
    return new Map();
  }
}

export function resolveChdNick(aliases, nick) {
  let key = normalizeNick(nick);
  const seen = new Set();
  while (aliases?.has(key) && !seen.has(key)) {
    seen.add(key);
    key = aliases.get(key);
  }
  return key;
}

export async function addChdNickAlias(filePath, oldNick, newNick) {
  const resolved = path.resolve(filePath);
  let data = { version: 1, aliases: {} };
  try {
    data = JSON.parse(await readFile(resolved, 'utf8'));
  } catch {
    // файл ещё не создан
  }
  data.version = 1;
  data.aliases = data.aliases ?? {};
  data.aliases[String(oldNick).trim()] = String(newNick).trim();
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return data;
}

let applyQueue = Promise.resolve();

export function applyCandidateIncrements(filePath, nicknames, aliases = new Map()) {
  const run = applyQueue.then(async () => {
    const resolved = path.resolve(filePath);
    const workbook = XLSX.readFile(resolved);
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
    if (rows.length === 0) throw new Error('Файл скидок пуст');

    const headers = rows[0].map((cell) => String(cell ?? '').trim());
    const nickIndex = headerIndex(headers, /ник|имя/i);
    const pointsIndex = headerIndex(headers, /общее|очк/i);
    const visitsIndex = headerIndex(headers, /чд.*сезон|посещ/i);
    const discountIndex = headerIndex(headers, /%/);
    if (nickIndex < 0 || pointsIndex < 0 || visitsIndex < 0 || discountIndex < 0) {
      throw new Error('В файле скидок не найдены нужные колонки');
    }

    const rowByNick = new Map();
    rows.slice(1).forEach((row, offset) => {
      const nick = String(row[nickIndex] ?? '').trim();
      if (nick) rowByNick.set(normalizeNick(nick), offset + 1);
    });

    let updated = 0;
    let added = 0;
    const seen = new Set();
    for (const rawNick of nicknames) {
      const nick = String(rawNick ?? '').trim();
      const key = resolveChdNick(aliases, nick);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      let rowIndex = rowByNick.get(key);
      if (rowIndex === undefined) {
        rowIndex = rows.length;
        rows.push([]);
        rowByNick.set(key, rowIndex);
        sheet[XLSX.utils.encode_cell({ r: rowIndex, c: nickIndex })] = { t: 's', v: nick };
        sheet[XLSX.utils.encode_cell({ r: rowIndex, c: visitsIndex })] = { t: 'n', v: 1 };
        sheet[XLSX.utils.encode_cell({ r: rowIndex, c: pointsIndex })] = { t: 'n', v: 1 };
        sheet[XLSX.utils.encode_cell({ r: rowIndex, c: discountIndex })] = { t: 'n', v: 0 };
        added += 1;
        continue;
      }

      const row = rows[rowIndex] ?? [];
      const visits = Number(String(row[visitsIndex] ?? 0).replace(',', '.')) || 0;
      const points = Number(String(row[pointsIndex] ?? 0).replace(',', '.')) || 0;
      const currentDiscount = Number(String(row[discountIndex] ?? 0).replace(',', '.')) || 0;
      const nextVisits = visits + 1;
      const nextPoints = points + 1;
      const nextDiscount = Math.min(
        CHD_MAX_DISCOUNT,
        Math.max(currentDiscount, discountForPoints(nextPoints)),
      );

      sheet[XLSX.utils.encode_cell({ r: rowIndex, c: visitsIndex })] = { t: 'n', v: nextVisits };
      sheet[XLSX.utils.encode_cell({ r: rowIndex, c: pointsIndex })] = { t: 'n', v: nextPoints };
      sheet[XLSX.utils.encode_cell({ r: rowIndex, c: discountIndex })] = { t: 'n', v: nextDiscount };
      updated += 1;
    }

    await copyFile(resolved, `${resolved}.bak`);
    if (sheet['!ref']) {
      const range = XLSX.utils.decode_range(sheet['!ref']);
      range.e.r = Math.max(range.e.r, rows.length - 1);
      range.e.c = Math.max(range.e.c, headers.length - 1);
      sheet['!ref'] = XLSX.utils.encode_range(range);
    }
    XLSX.writeFile(workbook, resolved);
    return { updated, added };
  });
  applyQueue = run.catch(() => {});
  return run;
}
