import { MessageFlags } from 'discord.js';
import { readTextAttachment } from '../lib/attachments.js';
import { resolveMemberNameResolver } from '../lib/member-cache.js';
import {
  buildCandidatesText,
  buildStatsReportText,
  buildTop17Text,
  isNewStatsSystem,
  parseStatsReport,
  searchStatsReport,
} from '../lib/stats-report.js';
import {
  STATS_REPORT_CANDIDATES_PREFIX,
  STATS_REPORT_FIND_MODAL_PREFIX,
  STATS_REPORT_FIND_PREFIX,
  STATS_REPORT_TOP_PREFIX,
  buildStatsFindModal,
  buildStatsListEmbed,
  buildStatsListEmbeds,
} from '../lib/stats-report-ui.js';

const STATS_UNAVAILABLE_MESSAGE =
  '⚠️ Статистика не найдена: сохранённая копия отсутствует, исходное сообщение недоступно или не распознано.';

async function rememberReport(ctx, sourceMessageId, report) {
  if (!report || !ctx.statsReportStore) return;
  try {
    await ctx.statsReportStore.save(sourceMessageId, report);
  } catch (error) {
    // Снимок — это резерв для уже опубликованных кнопок. Ошибка записи не должна
    // мешать публикации нового отчёта или поиску, пока исходник ещё доступен.
    ctx.logger?.warn?.(
      { err: error, sourceMessageId },
      'Не удалось сохранить снимок статистики',
    );
  }
}

async function loadReport(interaction, ctx, sourceMessageId) {
  const cached = ctx.statsReportStore?.get(sourceMessageId);
  if (cached) return cached;

  const { config, client, logger } = ctx;
  const channel = await client.channels.fetch(config.statsSourceChannelId);
  const message = await channel.messages.fetch(sourceMessageId).catch(() => null);
  if (!message) return null;
  const attachmentText = await readTextAttachment(message, logger);
  const report = parseStatsReport(attachmentText ?? message.content, message.createdAt);
  if (!report) return null;
  // Для отчётов, опубликованных до появления хранилища, сохраняем снимок при
  // первом успешном обращении, пока исходное сообщение ещё доступно.
  await rememberReport(ctx, sourceMessageId, report);
  return report;
}

async function loadReportEmojis(ctx) {
  try {
    const guild = await Promise.resolve(
      ctx.client.guilds.cache?.get(ctx.config.guildId) ??
        ctx.client.guilds.fetch(ctx.config.guildId),
    );
    const find = (name) => guild.emojis.cache.find((emoji) => emoji.name === name)?.toString();
    return {
      redCape: find('RedCape') ?? '🎽',
      champCape: find('ChampCape') ?? '🏆',
      t3Banner: find('T3Banner') ?? '🚩',
    };
  } catch {
    return {};
  }
}

async function loadNameResolver(ctx) {
  return resolveMemberNameResolver(ctx.client, ctx.config, ctx.logger);
}

async function replyList(interaction, ctx, sourceMessageId, kind) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const [report, emoji, resolveName] = await Promise.all([
      loadReport(interaction, ctx, sourceMessageId),
      loadReportEmojis(ctx),
      loadNameResolver(ctx),
    ]);
    if (!report) {
      await interaction.editReply({ content: STATS_UNAVAILABLE_MESSAGE });
      return;
    }
    const text =
      kind === 'candidates'
        ? `Всего: **${report.candidates.length}**\n\n${buildCandidatesText(report, emoji, resolveName)}`
        : buildTop17Text(report, emoji, resolveName);
    const topTitle = isNewStatsSystem(report)
      ? '💎 Топ-15 по символам (400+)'
      : '💎 Топ-17 по символам';
    await interaction.editReply({
      embeds: buildStatsListEmbeds(
        kind === 'candidates' ? '⚔️ Кандидаты на ЧД' : topTitle,
        text,
        kind === 'candidates' ? 0xed4245 : 0x3498db,
      ),
    });
  } catch (error) {
    ctx.logger.error({ err: error, sourceMessageId, kind }, 'Не удалось показать список статистики');
    await interaction.editReply({ content: '⚠️ Не удалось получить данные.' });
  }
}

export async function handleStatsReportCandidates(interaction, ctx) {
  const sourceMessageId = interaction.customId.slice(STATS_REPORT_CANDIDATES_PREFIX.length);
  await replyList(interaction, ctx, sourceMessageId, 'candidates');
}

export async function handleStatsReportTop(interaction, ctx) {
  const sourceMessageId = interaction.customId.slice(STATS_REPORT_TOP_PREFIX.length);
  await replyList(interaction, ctx, sourceMessageId, 'top17');
}

export async function handleStatsReportFind(interaction, ctx) {
  const sourceMessageId = interaction.customId.slice(STATS_REPORT_FIND_PREFIX.length);
  await interaction.showModal(buildStatsFindModal(sourceMessageId));
}

export async function handleStatsReportFindModal(interaction, ctx) {
  const sourceMessageId = interaction.customId.slice(STATS_REPORT_FIND_MODAL_PREFIX.length);
  const query = interaction.fields.getTextInputValue('query').trim();
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!query) {
    await interaction.editReply({ content: '⚠️ Укажите ник.' });
    return;
  }

  try {
    const report = await loadReport(interaction, ctx, sourceMessageId);
    if (!report) {
      await interaction.editReply({ content: STATS_UNAVAILABLE_MESSAGE });
      return;
    }
    const text = searchStatsReport(report, query);
    if (!text) {
      await interaction.editReply({ content: `По запросу **${query}** ничего не найдено.` });
      return;
    }
    await interaction.editReply({
      embeds: [buildStatsListEmbed(`🔎 Поиск: ${query}`, text)],
    });
  } catch (error) {
    ctx.logger.error({ err: error, sourceMessageId, query }, 'Не удалось найти персонажа');
    await interaction.editReply({ content: '⚠️ Не удалось выполнить поиск.' });
  }
}

export { buildStatsReportText };
