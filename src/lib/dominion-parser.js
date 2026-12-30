import { load } from 'cheerio';
import { splitDominionSections } from './stats.js';

function normalize(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function numberFrom(value) {
  const match = normalize(value).match(/-?\d[\d\s,]*/);
  return match ? Number(match[0].replace(/[^\d-]/g, '')) : 0;
}

function parseScore(value) {
  const parts = normalize(value).split(/\s*-\s*/);
  return {
    left: numberFrom(parts[0] ?? ''),
    right: numberFrom(parts[1] ?? ''),
  };
}

function parseTeam(value) {
  const text = normalize(value);
  const match = text.match(/^(.*?)\s*\((.+)\)\s*$/);
  if (!match) return { team: text, player: text };
  return { team: match[1].trim(), player: match[2].trim() };
}

function isGolden(text) {
  return /Золотая\s+Орда/i.test(text);
}

function parseSection(section, type, messageId) {
  const $ = load(section, null, false);
  const battles = [];
  $('table').each((_, table) => {
    const headers = $(table)
      .find('thead th')
      .toArray()
      .map((cell) => normalize($(cell).text()));
    const winnerIndex = headers.findIndex((header) => /Победители/i.test(header));
    const loserIndex = headers.findIndex((header) => /Проигравшие/i.test(header));
    if (winnerIndex < 0 || loserIndex < 0) return;

    const scoreIndex = headers.findIndex((header) => /Счет|Счёт/i.test(header));
    const timeIndex = headers.findIndex((header) => /Время/i.test(header));
    const pointsIndex = headers.findIndex((header) => /очки|№/i.test(header));
    const rows = $(table).find('tbody tr').toArray();
    for (const row of rows) {
      const cells = $(row).find('td').toArray();
      if (cells.length < 2) continue;
      const winnerText = normalize($(cells[winnerIndex]).text());
      const loserText = normalize($(cells[loserIndex]).text());
      const goldenWin = isGolden(winnerText);
      const goldenLose = isGolden(loserText);
      if (!goldenWin && !goldenLose) continue;

      const goldenCell = goldenWin ? winnerText : loserText;
      const opponentCell = goldenWin ? loserText : winnerText;
      const golden = parseTeam(goldenCell);
      const opponent = parseTeam(opponentCell);
      const score = parseScore(cells[scoreIndex] ? $(cells[scoreIndex]).text() : '');
      const index = battles.length;
      battles.push({
        id: `${messageId}:${type}:${index}`,
        sourceMessageId: messageId,
        type,
        leader: golden.player,
        opponent: `${opponent.team} (${opponent.player})`,
        won: goldenWin,
        scoreFor: goldenWin ? score.left : score.right,
        scoreAgainst: goldenWin ? score.right : score.left,
        time: timeIndex >= 0 ? normalize($(cells[timeIndex]).text()) : '',
        gamePoints: pointsIndex >= 0 ? numberFrom($(cells[pointsIndex]).text()) : 0,
        rating: null,
        ratedBy: null,
        ratedAt: null,
      });
    }
  });
  return battles;
}

export function parseDominionReport(content, messageId = 'message') {
  const { champion, ordinary } = splitDominionSections(content);
  const dedupe = (battles) => {
    const seen = new Set();
    return battles.filter((battle) => {
      const key = [
        battle.type,
        battle.leader,
        battle.opponent,
        battle.scoreFor,
        battle.scoreAgainst,
      ].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const championBattles = dedupe(
    champion.flatMap((section) => parseSection(section, 'champion', messageId)),
  );
  const ordinaryBattles = dedupe(
    ordinary.flatMap((section) => parseSection(section, 'ordinary', messageId)),
  );
  championBattles.forEach((battle, index) => {
    battle.id = `${messageId}:champion:${index}`;
  });
  ordinaryBattles.forEach((battle, index) => {
    battle.id = `${messageId}:ordinary:${index}`;
  });
  return {
    champion: championBattles,
    ordinary: ordinaryBattles,
  };
}

export function summarizeBattles(battles) {
  const wins = battles.filter((battle) => battle.won).length;
  const total = battles.length;
  return {
    total,
    wins,
    losses: total - wins,
    winRate: total > 0 ? Math.round((wins / total) * 1000) / 10 : 0,
  };
}

export function leaderKey(name) {
  return normalize(name).toLocaleLowerCase('ru-RU');
}
