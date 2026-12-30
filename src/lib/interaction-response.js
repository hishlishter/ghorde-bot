import { MessageFlags } from 'discord.js';
import { ApplicationError } from './applications.js';
import { AuctionError, RchdError } from './errors.js';

const EXPIRED_INTERACTION_CODES = new Set([10062, 40060]);
const STALE_INTERACTION_TEXT =
  '⚠️ Это действие устарело или уже не поддерживается. Откройте актуальную панель и попробуйте снова.';

export function isExpiredInteractionError(error) {
  return EXPIRED_INTERACTION_CODES.has(Number(error?.code));
}

export function toUserErrorMessage(error) {
  if (
    error instanceof ApplicationError ||
    error instanceof AuctionError ||
    error instanceof RchdError
  ) {
    return `⚠️ ${error.message}`;
  }
  return '⚠️ Произошла внутренняя ошибка. Попробуйте позже.';
}

function interactionLogMeta(interaction) {
  return {
    interaction: interaction?.isRepliable?.() ? interaction.customId : undefined,
    userId: interaction?.user?.id,
  };
}

function logExpiredInteraction(interaction, logger, error) {
  logger?.warn?.(
    { code: Number(error?.code), ...interactionLogMeta(interaction) },
    'Взаимодействие истекло до ответа бота',
  );
}

/**
 * Сообщает пользователю об ошибке взаимодействия. Не пытается отвечать
 * на уже просроченный или повторно подтверждённый запрос (10062/40060).
 */
export async function reportInteractionFailure(error, interaction, logger) {
  if (isExpiredInteractionError(error)) {
    logExpiredInteraction(interaction, logger, error);
    return false;
  }

  logger?.error?.(
    { err: error, ...interactionLogMeta(interaction) },
    'Необработанная ошибка взаимодействия',
  );
  if (!interaction?.isRepliable?.()) return false;

  const content = toUserErrorMessage(error);
  try {
    if (interaction.deferred) {
      await interaction.editReply({ content });
    } else if (interaction.replied) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
    return true;
  } catch (replyError) {
    if (isExpiredInteractionError(replyError)) {
      logExpiredInteraction(interaction, logger, replyError);
    } else {
      logger?.warn?.({ err: replyError }, 'Не удалось сообщить об ошибке пользователю');
    }
    return false;
  }
}

/**
 * Безопасный ответ на взаимодействие: сам выбирает reply / editReply / followUp
 * в зависимости от того, подтверждено ли взаимодействие.
 */
export async function respondToInteraction(interaction, payload, logger) {
  try {
    if (interaction.deferred) {
      return await interaction.editReply(payload);
    }
    if (interaction.replied) {
      return await interaction.followUp({ ...payload, flags: MessageFlags.Ephemeral });
    }
    return await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
  } catch (error) {
    if (isExpiredInteractionError(error)) {
      logExpiredInteraction(interaction, logger, error);
    } else {
      logger?.warn?.({ err: error }, 'Не удалось ответить на взаимодействие');
    }
    return null;
  }
}

export async function replyStaleInteraction(interaction, logger) {
  if (!interaction?.isRepliable?.()) return;
  await respondToInteraction(interaction, { content: STALE_INTERACTION_TEXT }, logger);
}
