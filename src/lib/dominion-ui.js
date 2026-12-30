import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';

export const DOMINION_VIEW_CD_PREFIX = 'dominion:cd:';
export const DOMINION_VIEW_OD_PREFIX = 'dominion:od:';
export const DOMINION_MAIN_PREFIX = 'dominion:main:';
export const DOMINION_TOP_ID = 'dominion:top';
export const DOMINION_LEADERS_PREFIX = 'dominion:leaders:';
export const DOMINION_LEADER_PREFIX = 'dominion:leader:';
export const DOMINION_RATE_PREFIX = 'dominion:rate:';

function formatDate(date) {
  return new Date(date).toLocaleDateString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function buildDominionMainEmbed(report, date = new Date()) {
  const champion = report.champion ?? [];
  const ordinary = report.ordinary ?? [];
  const wins = (items) => items.filter((item) => item.won).length;
  const rate = (items) => (items.length ? ((wins(items) / items.length) * 100).toFixed(1) : '0.0');
  return new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle(`🏰 Доминион · ${formatDate(date)}`)
    .setDescription(
      [
        `🏆 **ЧД:** ${wins(champion)} побед из ${champion.length} · ${rate(champion)}%`,
        `🛡 **ОД:** ${wins(ordinary)} побед из ${ordinary.length} · ${rate(ordinary)}%`,
        '',
        'Выбери раздел:',
      ].join('\n'),
    );
}

export function buildDominionMainComponents(sourceMessageId) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${DOMINION_VIEW_CD_PREFIX}${sourceMessageId}`)
        .setLabel('ЧД')
        .setEmoji('⚔️')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${DOMINION_VIEW_OD_PREFIX}${sourceMessageId}`)
        .setLabel('ОД')
        .setEmoji('🛡')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(DOMINION_TOP_ID)
        .setLabel('ТОП-ЧД')
        .setEmoji('🏆')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function typeLabel(type) {
  return type === 'champion' ? 'ЧД' : 'ОД';
}

function leadersOf(battles) {
  const map = new Map();
  for (const battle of battles) {
    const group = map.get(battle.leader) ?? {
      leader: battle.leader,
      wins: 0,
      losses: 0,
      battles: 0,
    };
    group.battles += 1;
    if (battle.won) group.wins += 1;
    else group.losses += 1;
    map.set(battle.leader, group);
  }
  return [...map.values()].sort(
    (a, b) => b.wins - a.wins || a.losses - b.losses || a.leader.localeCompare(b.leader, 'ru'),
  );
}

export function buildDominionLeaders(battles, type, sourceMessageId) {
  const leaders = leadersOf(battles);
  const lines = leaders.map(
    (leader, index) =>
      `${index + 1}. **${leader.leader}** — ${leader.wins} побед, ${leader.losses} поражений`,
  );
  const embed = new EmbedBuilder()
    .setColor(type === 'champion' ? 0xed4245 : 0x3498db)
    .setTitle(`⚔️ ${typeLabel(type)} · выбери лидера`)
    .setDescription(lines.join('\n') || 'Боёв нет.');
  const rows = [];
  for (let start = 0; start < leaders.length; start += 5) {
    const batch = leaders.slice(start, start + 5);
    rows.push(
      new ActionRowBuilder().addComponents(
        ...batch.map((leader, offset) =>
          new ButtonBuilder()
            .setCustomId(`${DOMINION_LEADER_PREFIX}${type}:${sourceMessageId}:${start + offset}`)
            .setLabel(leader.leader.slice(0, 40))
            .setStyle(ButtonStyle.Secondary),
        ),
      ),
    );
  }
  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${DOMINION_MAIN_PREFIX}${sourceMessageId}`)
        .setLabel('Назад')
        .setStyle(ButtonStyle.Secondary),
    ),
  );
  return { embed, components: rows.slice(0, 5), leaders };
}

export function buildLeaderBattlesEmbed(battles, leader, type) {
  const team = battles.filter((battle) => battle.leader === leader);
  const wins = team.filter((battle) => battle.won).length;
  const lines = team.map((battle) => {
    const icon = battle.won ? '✅' : '❌';
    const ownScore = battle.scoreFor;
    const enemyScore = battle.scoreAgainst;
    const result = battle.won ? 'Победа' : 'Поражение';
    return [
      `${icon} ${result} · ${battle.time || '—'}`,
      `Золотая Орда (${battle.leader}) — ${ownScore}`,
      `${battle.opponent} — ${enemyScore}`,
    ].join('\n');
  });
  return new EmbedBuilder()
    .setColor(type === 'champion' ? 0xed4245 : 0x3498db)
    .setTitle(`⚔️ ${typeLabel(type)} · ${leader}`)
    .setDescription(
      [
        `Боёв: **${team.length}** · Побед: **${wins}** · Поражений: **${team.length - wins}**`,
        '',
        ...lines,
      ].join('\n\n').slice(0, 4096),
    );
}

export function buildLeaderBackComponents(type, sourceMessageId) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(
          type === 'champion'
            ? `${DOMINION_VIEW_CD_PREFIX}${sourceMessageId}`
            : `${DOMINION_VIEW_OD_PREFIX}${sourceMessageId}`,
        )
        .setLabel('Назад к лидерам')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

export function buildDominionTopEmbed(store) {
  const state = store.getState();
  const top = store.getTop();
  const lines = top.length
    ? top.map((item, index) => {
        const medal = ['🥇', '🥈', '🥉'][index] ?? `${index + 1}.`;
        return `${medal} **${item.leader}** — ${item.points} баллов · ${item.wins} побед, ${item.losses} поражений`;
      })
    : ['Пока нет оценённых боёв.'];
  return new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle('🏆 ТОП ЧД-ПАТИ')
    .setDescription(
      [`Цикл ${state.meta.cycleNumber} · ЧД ${state.meta.cdCount} из 4`, '', ...lines].join(
        '\n',
      ),
    );
}

export function buildRatingPanelEmbed(battle, { position = 1, total = 1 } = {}) {
  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle('🏆 Оценка ЧД-боёв')
    .setDescription(
      [
        `Бой ${position} из ${total}`,
        '',
        `✅ Победа · ${battle.time || '—'}`,
        `Золотая Орда (${battle.leader}) — ${battle.scoreFor}`,
        `${battle.opponent} — ${battle.scoreAgainst}`,
        '',
        'Оцени бой от 1 до 3 баллов. Оценка не изменяется.',
      ].join('\n'),
    );
}

export function buildRatingPanelComponents(battle) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${DOMINION_RATE_PREFIX}${battle.id}:1`)
        .setLabel('1 балл')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${DOMINION_RATE_PREFIX}${battle.id}:2`)
        .setLabel('2 балла')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${DOMINION_RATE_PREFIX}${battle.id}:3`)
        .setLabel('3 балла')
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}
