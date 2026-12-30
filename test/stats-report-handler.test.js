import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { handleStatsReportFindModal } from '../src/handlers/stats-report.js';
import { handleStatsMessage } from '../src/handlers/stats.js';
import { parseStatsReport } from '../src/lib/stats-report.js';
import { StatsReportStore } from '../src/lib/stats-report-store.js';

const SOURCE_ID = '900000000000000001';
const SOURCE_CHANNEL_ID = '800000000000000001';
const TARGET_CHANNEL_ID = '800000000000000002';
const GUILD_ID = '700000000000000001';
const CREATED_AT = new Date('2026-12-20T19:10:01.000Z');

const PLAYER_HTML = [
  '<b>Накидок свободно (обычных/чемпионских):</b>: 26 / 52<br>',
  '<b>Набрано Славы:</b> 449<br><b>Кандидатов:</b> 0<br>',
  '<table><thead><tr><th>№</th><th>Имя</th><th>Ранг</th><th>ГС</th><th>Накидка</th>',
  '<th>Известность за неделю</th><th>Последний онлайн</th></tr></thead><tbody>',
  '<tr><td>1</td><td>Ова</td><td>Казначей</td><td>32706,7</td><td>Знамя 3 поколения</td><td>268838</td><td>20.12.2026</td></tr>',
  '<tr><td>2</td><td>Мордоворот</td><td>Лидер</td><td>0</td><td>Чемпионская</td><td>90590</td><td>20.12.2026</td></tr>',
  '</tbody></table><b>Всего участников:</b> 2<br>',
].join('');

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-stats-handler-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await StatsReportStore.open(path.join(directory, 'stats-reports.json'));
  return { store };
}

function createLogger() {
  const entries = { info: [], warn: [], error: [] };
  return {
    entries,
    info(meta, message) {
      entries.info.push({ meta, message });
    },
    warn(meta, message) {
      entries.warn.push({ meta, message });
    },
    error(meta, message) {
      entries.error.push({ meta, message });
    },
  };
}

function createModalInteraction(sourceId, query) {
  const state = { deferred: [], edits: [] };
  return {
    state,
    customId: `stats:report:find-modal:${sourceId}`,
    fields: {
      getTextInputValue(name) {
        assert.equal(name, 'query');
        return query;
      },
    },
    async deferReply(options) {
      state.deferred.push(options);
    },
    async editReply(payload) {
      state.edits.push(payload);
    },
  };
}

test('поиск статистики: использует сохранённый снимок и не обращается к Discord', async (t) => {
  const { store } = await setup(t);
  const report = parseStatsReport(PLAYER_HTML, CREATED_AT);
  assert.ok(report);
  await store.save(SOURCE_ID, report);

  let channelFetches = 0;
  const ctx = {
    config: { statsSourceChannelId: SOURCE_CHANNEL_ID },
    client: {
      channels: {
        async fetch() {
          channelFetches += 1;
          throw new Error('Исходный канал не должен запрашиваться при наличии снимка');
        },
      },
    },
    statsReportStore: store,
    logger: createLogger(),
  };

  const first = createModalInteraction(SOURCE_ID, 'ова');
  await handleStatsReportFindModal(first, ctx);
  assert.equal(channelFetches, 0);
  assert.equal(first.state.deferred.length, 1);
  assert.equal(first.state.edits.length, 1);
  const firstEmbed = first.state.edits[0].embeds[0].toJSON();
  assert.equal(firstEmbed.title, '🔎 Поиск: ова');
  assert.match(firstEmbed.description, /Ова/);
  assert.match(firstEmbed.description, /32706,7/);

  const second = createModalInteraction(SOURCE_ID, 'Мордоворот');
  await handleStatsReportFindModal(second, ctx);
  assert.equal(channelFetches, 0);
  assert.match(second.state.edits[0].embeds[0].toJSON().description, /Мордоворот/);
});

test('поиск статистики: для старого отчёта загружает исходник один раз и кэширует его', async (t) => {
  const { store } = await setup(t);
  let channelFetches = 0;
  let messageFetches = 0;
  const message = {
    id: SOURCE_ID,
    content: PLAYER_HTML,
    createdAt: CREATED_AT,
    attachments: new Map(),
  };
  const ctx = {
    config: { statsSourceChannelId: SOURCE_CHANNEL_ID },
    client: {
      channels: {
        async fetch(channelId) {
          channelFetches += 1;
          assert.equal(channelId, SOURCE_CHANNEL_ID);
          return {
            messages: {
              async fetch(messageId) {
                messageFetches += 1;
                return messageId === SOURCE_ID ? message : null;
              },
            },
          };
        },
      },
    },
    statsReportStore: store,
    logger: createLogger(),
  };
  assert.equal(store.get(SOURCE_ID), null);

  const first = createModalInteraction(SOURCE_ID, 'Ова');
  await handleStatsReportFindModal(first, ctx);
  assert.equal(channelFetches, 1);
  assert.equal(messageFetches, 1);
  assert.match(first.state.edits[0].embeds[0].toJSON().description, /Ова/);
  assert.ok(store.get(SOURCE_ID));
  assert.equal(store.get(SOURCE_ID).playersCount, 2);

  const second = createModalInteraction(SOURCE_ID, 'Мордоворот');
  await handleStatsReportFindModal(second, ctx);
  assert.equal(channelFetches, 1);
  assert.equal(messageFetches, 1);
  assert.match(second.state.edits[0].embeds[0].toJSON().description, /Мордоворот/);
});

test('поиск статистики: без снимка и исходника показывает понятную причину', async (t) => {
  const { store } = await setup(t);
  const ctx = {
    config: { statsSourceChannelId: SOURCE_CHANNEL_ID },
    client: {
      channels: {
        async fetch() {
          return { messages: { async fetch() { return null; } } };
        },
      },
    },
    statsReportStore: store,
    logger: createLogger(),
  };
  const interaction = createModalInteraction('missing-source', 'Ова');
  await handleStatsReportFindModal(interaction, ctx);
  assert.match(interaction.state.edits[0].content, /сохранённая копия отсутствует/);
  assert.match(interaction.state.edits[0].content, /исходное сообщение недоступно/);
});

test('публикация статистики: сохраняет снимок до отправки отчёта', async (t) => {
  const { store } = await setup(t);
  const logger = createLogger();
  const reactions = [];
  let sent;
  const guild = {
    emojis: { cache: { find: () => undefined } },
    members: { cache: new Map(), fetch: async () => {} },
  };
  const target = {
    isTextBased: () => true,
    isThread: () => false,
    async send(payload) {
      // К этому моменту снимок уже должен существовать.
      assert.ok(store.has(SOURCE_ID));
      sent = payload;
      return { id: '900000000000000002' };
    },
  };
  const ctx = {
    config: {
      guildId: GUILD_ID,
      statsSourceChannelId: SOURCE_CHANNEL_ID,
      statsTargetId: TARGET_CHANNEL_ID,
    },
    client: {
      user: { id: '900000000000000099' },
      guilds: { fetch: async (id) => (assert.equal(id, GUILD_ID), guild) },
      channels: {
        fetch: async (id) => (assert.equal(id, TARGET_CHANNEL_ID), target),
      },
    },
    statsReportStore: store,
    logger,
  };
  const message = {
    id: SOURCE_ID,
    channelId: SOURCE_CHANNEL_ID,
    author: { id: '900000000000000010', username: 'tester' },
    content: PLAYER_HTML,
    createdAt: CREATED_AT,
    attachments: new Map(),
    async react(emoji) {
      reactions.push(emoji);
    },
  };

  await handleStatsMessage(message, ctx);

  assert.ok(sent);
  assert.deepEqual(reactions, ['✅']);
  assert.match(sent.content, /Статистика гильдии/);
  const snapshot = store.get(SOURCE_ID);
  assert.equal(snapshot.playersCount, 2);
  assert.equal(snapshot.date, '20.12.2026');
  assert.equal(snapshot.tables[0].rows[0][1], 'Ова');
  assert.equal(logger.entries.error.length, 0);
  assert.ok(logger.entries.info.some((entry) => entry.message === 'Снимок статистики сохранён'));
});
