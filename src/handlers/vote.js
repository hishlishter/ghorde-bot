import { MessageFlags } from 'discord.js';
import { ApplicationError, castVote } from '../lib/applications.js';
import { refreshApplicationMessage } from '../lib/messages.js';

export async function handleVoteButton(interaction, ctx, choice) {
  const { config, store, client, logger } = ctx;

  if (interaction.user.bot) {
    await interaction.reply({
      content: 'Боты не участвуют в голосовании.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (
    config.guestRoleId &&
    interaction.member?.roles?.cache?.has(config.guestRoleId)
  ) {
    await interaction.reply({
      content: 'Гости не могут голосовать по заявкам. Дождитесь принятия в гильдию.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const applicationId = interaction.customId.split(':').slice(2).join(':');

  try {
    const application = store.getApplication(applicationId);
    if (!application || application.guildId !== config.guildId) {
      throw new ApplicationError('Заявка не найдена.', 'NOT_FOUND');
    }
    if (interaction.channelId !== application.threadId) {
      throw new ApplicationError('Голосовать можно только в публикации заявки.', 'WRONG_CHANNEL');
    }

    const { application: updated, changed, previous } = await castVote(store, {
      applicationId,
      userId: interaction.user.id,
      choice,
    });

    const choiceLabel =
      choice === 'for' ? 'ЗА' : choice === 'against' ? 'ПРОТИВ' : 'НЕЙТРАЛЕН';
    let content;
    if (!changed) {
      content = `Ваш голос «${choiceLabel}» уже учтён.`;
    } else if (previous) {
      content = `Голос изменён на «${choiceLabel}».`;
    } else {
      content = `Голос «${choiceLabel}» учтён.`;
    }

    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    await refreshApplicationMessage(client, updated, config.voteQuorum, logger);
  } catch (error) {
    if (error instanceof ApplicationError) {
      await interaction.reply({
        content: `⚠️ ${error.message}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    logger.error({ err: error, applicationId }, 'Ошибка голосования');
    await interaction.reply({
      content: '⚠️ Не удалось сохранить голос. Попробуйте ещё раз.',
      flags: MessageFlags.Ephemeral,
    });
  }
}
