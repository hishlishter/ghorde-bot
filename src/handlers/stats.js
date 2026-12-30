import { EmbedBuilder } from 'discord.js';
import { readTextAttachment } from '../lib/attachments.js';
import { applyCandidateIncrements, loadChdNickAliases } from '../lib/chd-discounts.js';
import { extractHtmlSections, tablesToText } from '../lib/stats.js';
import { buildStatsSearchComponents } from '../lib/stats-search-ui.js';
import { resolveMemberNameResolver } from '../lib/member-cache.js';
import {
  buildStatsReportText,
  isNewStatsSystem,
  parseStatsReport,
} from '../lib/stats-report.js';
import {
  buildStatsReportComponents,
  buildStatsReportEmbed,
} from '../lib/stats-report-ui.js';

const processedMessages = new Set();

async function statsReportEmojis(client, config) {
  try {
    const guild = await client.guilds.fetch(config.guildId);
    const find = (name) => guild.emojis.cache.find((emoji) => emoji.name === name)?.toString();
    return {
      redCape: find('RedCape') ?? '🎽',
      champCape: find('ChampCape') ?? '🏆',
      banner: find('Banner') ?? find('T3Banner') ?? '🚩',
    };
  } catch {
    return {};
  }
}

async function statsReportNameResolver(client, config, logger) {
  return resolveMemberNameResolver(client, config, logger);
}

export async function handleStatsMessage(message, ctx) {
  const { config, client, logger } = ctx;

  if (!config.statsSourceChannelId) return;
  if (message.channelId !== config.statsSourceChannelId) return;
  if (message.author.id === client.user.id) return;
  if (processedMessages.has(message.id)) return;

  const attachmentText = await readTextAttachment(message, logger);
  const content = attachmentText ?? message.content;
  if (!/<(table|tr|td|th)[\s>]/i.test(content)) return;

  processedMessages.add(message.id);
  if (processedMessages.size > 1000) {
    processedMessages.clear();
    processedMessages.add(message.id);
  }

  try {
    const report = parseStatsReport(content, message.createdAt);
    const target = await client.channels.fetch(config.statsTargetId);
    if (!target?.isTextBased()) {
      throw new Error('STATS_TARGET_ID не является текстовым каналом или веткой');
    }
    if (target.isThread() && target.archived) {
      await target.setArchived(false, 'Новая статистика');
    }

    const date = new Date();
    const stamp = date.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
    if (report) {
      if (ctx.statsReportStore) {
        try {
          await ctx.statsReportStore.save(message.id, report);
          logger.info({ messageId: message.id }, 'Снимок статистики сохранён');
        } catch (error) {
          // Публикация отчёта важнее снимка: при ошибке записи поиск ещё сможет
          // работать по исходному сообщению, пока оно доступно.
          logger.error(
            { err: error, messageId: message.id },
            'Не удалось сохранить снимок статистики',
          );
        }
      }
      const reportText = buildStatsReportText(
        report,
        await statsReportEmojis(client, config),
        await statsReportNameResolver(client, config, logger),
      );
      await target.send({
        content: `📊 **Статистика гильдии**\nИсточник: <#${message.channelId}> • ${message.author.username} • ${stamp}`,
        embeds: [buildStatsReportEmbed(report, reportText)],
        components: buildStatsReportComponents(message.id, {
          newSystem: isNewStatsSystem(report),
        }),
        allowedMentions: { parse: [] },
      });
    } else {
      const chunks = tablesToText(extractHtmlSections(content));
      if (chunks.length === 0) {
        logger.warn({ messageId: message.id }, 'В сообщении не найдены HTML-таблицы');
        return;
      }
      const embeds = chunks.map((chunk, index) =>
        new EmbedBuilder()
          .setColor(0x3498db)
          .setTitle(
            index === 0 ? '📊 Статистика гильдии' : '📊 Статистика гильдии (продолжение)',
          )
          .setDescription(chunk),
      );
      await target.send({
        content: `📊 **Статистика гильдии**\nИсточник: <#${message.channelId}> • ${message.author.username} • ${stamp}`,
        embeds,
        components: buildStatsSearchComponents(message.id),
        allowedMentions: { parse: [] },
      });
    }

    if (report?.candidates?.length) {
      try {
        const result = await applyCandidateIncrements(
          config.chdDiscountsFile,
          report.candidates.map((candidate) => candidate.name),
          await loadChdNickAliases(config.chdNickAliasesFile),
        );
        logger.info(
          { messageId: message.id, ...result },
          'Кандидаты ЧД добавлены в файл скидок',
        );
      } catch (error) {
        logger.error(
          { err: error, messageId: message.id },
          'Не удалось обновить файл скидок кандидатами ЧД',
        );
      }
    }

    await message.react('✅').catch(() => {});
    logger.info({ messageId: message.id, targetId: target.id }, 'Статистика опубликована');
  } catch (error) {
    processedMessages.delete(message.id);
    logger.error({ err: error, messageId: message.id }, 'Ошибка публикации статистики');
    await message.react('⚠️').catch(() => {});
  }
}
