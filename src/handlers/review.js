import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { ApplicationError, decideApplication } from '../lib/applications.js';
import {
  buildDecisionLogEmbed,
  buildReviewConfirmation,
} from '../lib/discord-ui.js';
import { closeApplicationThread, notifyApplicant } from '../lib/messages.js';
import { setApplicationTag } from '../lib/tags.js';
import { removeApplicationPermissions } from '../lib/thread-permissions.js';

const decisionLocks = new Set();

const DECISION_BY_ACTION = {
  accept: 'accepted',
  reject: 'rejected',
};

const DM_TEXT = {
  accepted: 'Ваша заявка на вступление принята. Добро пожаловать!',
  rejected: 'Ваша заявка на вступление отклонена. Спасибо за интерес.',
};

function getCachedGuild(client, guildId) {
  return client.guilds.cache?.get(guildId) ?? client.guilds.fetch(guildId);
}

function fetchGuildMember(guild, userId) {
  return guild.members.cache?.get(userId) ?? guild.members.fetch(userId);
}

function fetchGuildRole(guild, roleId) {
  return guild.roles.cache?.get(roleId) ?? guild.roles.fetch(roleId);
}

function isReviewer(interaction, config) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  if (config.reviewerRoleId && interaction.member?.roles?.cache?.has(config.reviewerRoleId)) {
    return true;
  }
  return false;
}

async function replyNotReviewer(interaction) {
  const payload = {
    content: '⛔ Это действие доступно только администраторам или роли с правом управления заявками.',
    flags: MessageFlags.Ephemeral,
  };
  if (interaction.deferred || interaction.replied) {
    await interaction.followUp(payload);
  } else {
    await interaction.reply(payload);
  }
}

export async function handleReviewButton(interaction, ctx, action) {
  const { config, store } = ctx;

  if (!isReviewer(interaction, config)) {
    await replyNotReviewer(interaction);
    return;
  }

  if (action === 'cancel') {
    await interaction.update({
      content: 'Действие отменено.',
      embeds: [],
      components: [],
    });
    return;
  }

  if (!DECISION_BY_ACTION[action]) {
    throw new Error(`Неизвестное действие: ${action}`);
  }

  const applicationId = interaction.customId.split(':').slice(2).join(':');
  const application = store.getApplication(applicationId);

  if (!application || application.guildId !== config.guildId) {
    if (action === 'reject' && interaction.channel?.isThread()) {
      await interaction.reply({
        content: '⚠️ Заявка отсутствует в базе. Закрываю ветку как ошибочную.',
        flags: MessageFlags.Ephemeral,
      });
      await interaction.channel
        .setArchived(true, `Закрытие ошибочной заявки ${interaction.user.id}`)
        .catch(() => {});
      await interaction.channel
        .setLocked(true, `Закрытие ошибочной заявки ${interaction.user.id}`)
        .catch(() => {});
      return;
    }
    await interaction.reply({
      content: '⚠️ Заявка не найдена.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (application.status !== 'open') {
    await interaction.reply({
      content: '⚠️ Заявка уже закрыта.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const confirmation = buildReviewConfirmation(application, action, {
    memberRoleId: config.memberRoleId,
  });

  await interaction.reply({
    embeds: [confirmation.embed],
    components: confirmation.components,
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleReviewConfirm(interaction, ctx) {
  const { config, store, client, logger, refreshPresence } = ctx;

  if (!isReviewer(interaction, config)) {
    await replyNotReviewer(interaction);
    return;
  }

  const parts = interaction.customId.split(':');
  const action = parts[2];
  const applicationId = parts.slice(3).join(':');
  const decision = DECISION_BY_ACTION[action];

  if (!decision) {
    await interaction.reply({
      content: '⚠️ Неизвестное действие.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferUpdate();

  if (decisionLocks.has(applicationId)) {
    await interaction.editReply({ content: '⏳ По этой заявке уже выполняется действие.' });
    return;
  }

  decisionLocks.add(applicationId);
  let roleGranted = false;
  let acceptedMember = null;

  try {
    const current = store.getApplication(applicationId);
    if (!current || current.guildId !== config.guildId) {
      if (decision === 'rejected' && interaction.channel?.isThread()) {
        await interaction.channel
          .setArchived(true, `Закрытие ошибочной заявки ${interaction.user.id}`)
          .catch(() => {});
        await interaction.channel
          .setLocked(true, `Закрытие ошибочной заявки ${interaction.user.id}`)
          .catch(() => {});
        await interaction.editReply({
          content: '⚠️ Заявка отсутствует в базе. Ветка закрыта.',
        });
        return;
      }
      throw new ApplicationError('Заявка не найдена.', 'NOT_FOUND');
    }
    if (current.status !== 'open') {
      throw new ApplicationError('Заявка уже закрыта.', 'CLOSED');
    }

    if (decision === 'accepted') {
      const guild = await getCachedGuild(client, config.guildId);
      const [member, role] = await Promise.all([
        fetchGuildMember(guild, current.applicantId),
        fetchGuildRole(guild, config.memberRoleId),
      ]);
      const me = guild.members.me ?? (await guild.members.fetchMe());
      acceptedMember = member;

      if (!role) throw new ApplicationError('Роль участника не найдена на сервере.', 'ROLE_NOT_FOUND');
      if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
        throw new ApplicationError('У бота нет права «Управлять ролями».', 'MISSING_PERMISSION');
      }
      if (me.roles.highest.comparePositionTo(role) <= 0) {
        throw new ApplicationError(
          'Роль бота должна находиться выше роли участника в настройках ролей.',
          'ROLE_HIERARCHY',
        );
      }

      const alreadyHadRole = member.roles.cache.has(role.id);
      if (!alreadyHadRole) {
        await member.roles.add(
          role,
          `Заявка ${current.id} принята администратором ${interaction.user.id}`,
        );
        roleGranted = true;
      }

      const rolesToRemove = [
        ...new Set(
          [config.pendingRoleId, config.guestRoleId].filter(
            (roleId) => roleId && member.roles.cache.has(roleId),
          ),
        ),
      ];
      if (rolesToRemove.length > 0) {
        await member.roles
          .remove(rolesToRemove, 'Заявка принята')
          .catch((error) => logger.warn({ err: error }, 'Не удалось снять роль при принятии'));
      }
    }

    let decided;
    try {
      decided = await decideApplication(store, {
        applicationId,
        adminId: interaction.user.id,
        decision,
      });
    } catch (error) {
      if (roleGranted) {
        try {
          const member =
            acceptedMember ??
            (await fetchGuildMember(
              await getCachedGuild(client, config.guildId),
              current.applicantId,
            ));
          await member.roles.remove(config.memberRoleId, 'Не удалось сохранить решение по заявке');
        } catch (rollbackError) {
          logger.error(
            { err: rollbackError, applicationId },
            'Не удалось откатить выдачу роли после ошибки сохранения',
          );
        }
      }
      throw error;
    }

    const warnings = [];

    const nicknameTask = (async () => {
      if (
        !(
          config.setNicknameOnAccept &&
          decided.status === 'accepted' &&
          acceptedMember &&
          decided.answers?.characterName
        )
      ) {
        return null;
      }
      const nickname = String(decided.answers.characterName)
        .replace(/[\r\n\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 32);
      if (!nickname) return null;
      const guild = await getCachedGuild(client, config.guildId);
      if (guild.ownerId === acceptedMember.id) {
        return 'Ник владельца сервера изменить нельзя.';
      }
      try {
        await acceptedMember.setNickname(
          nickname,
          `Заявка ${decided.id} принята администратором ${interaction.user.id}`,
        );
        return null;
      } catch (error) {
        logger.warn({ err: error, applicationId }, 'Не удалось изменить ник участника');
        return 'Заявка принята, но ник изменить не удалось.';
      }
    })();

    const permissionsTask = removeApplicationPermissions(client, decided, logger);

    const threadTask = (async () => {
      const thread =
        client.channels.cache?.get(decided.threadId) ??
        (await client.channels.fetch(decided.threadId).catch(() => null));
      const threadWarnings = [];
      if (thread?.isThread()) {
        const tagId = decided.status === 'accepted' ? config.tagAcceptedId : config.tagRejectedId;
        const tagChanged = await setApplicationTag(
          thread,
          tagId,
          logger,
          decided.status === 'accepted' ? 'Заявка принята' : 'Заявка отклонена',
        );
        if (!tagChanged) threadWarnings.push('Не удалось сменить тег заявки.');
      } else {
        threadWarnings.push('Публикация заявки не найдена.');
      }
      threadWarnings.push(
        ...(await closeApplicationThread(client, decided, logger, {
          quorum: config.voteQuorum,
          thread,
        })),
      );
      return threadWarnings;
    })();

    const dmTask = notifyApplicant(
      client,
      decided,
      DM_TEXT[decided.status] ?? DM_TEXT.rejected,
      logger,
    ).then((sent) => (sent ? null : 'Не удалось отправить личное сообщение заявителю.'));

    const logTask = sendLog(client, config, decided, interaction.user.id, logger).then((logged) =>
      logged ? null : 'Не удалось записать решение в лог-канал.',
    );

    const [nicknameWarning, , threadWarnings, dmWarning, logWarning] = await Promise.all([
      nicknameTask,
      permissionsTask,
      threadTask,
      dmTask,
      logTask,
    ]);
    if (nicknameWarning) warnings.push(nicknameWarning);
    warnings.push(...threadWarnings);
    if (dmWarning) warnings.push(dmWarning);
    if (logWarning) warnings.push(logWarning);

    const summary =
      decided.status === 'accepted'
        ? '✅ Заявка принята, роль выдана.'
        : '✅ Заявка отклонена.';

    await interaction.editReply({
      content: [summary, ...warnings.map((warning) => `⚠️ ${warning}`)].join('\n'),
      embeds: [],
      components: [],
    });

    void refreshPresence?.();
    logger.info(
      { applicationId, status: decided.status, adminId: interaction.user.id },
      'Администратор закрыл заявку',
    );
  } catch (error) {
    const message =
      error instanceof ApplicationError
        ? error.message
        : 'Не удалось применить решение. Проверьте права бота и попробуйте снова.';

    if (!(error instanceof ApplicationError)) {
      logger.error({ err: error, applicationId, action }, 'Ошибка применения решения по заявке');
    }

    await interaction.editReply({
      content: `⚠️ ${message}`,
      embeds: [],
      components: [],
    });
  } finally {
    decisionLocks.delete(applicationId);
  }
}

async function sendLog(client, config, application, adminId, logger) {
  if (!config.logChannelId) return true;
  try {
    const channel =
      client.channels.cache?.get(config.logChannelId) ??
      (await client.channels.fetch(config.logChannelId));
    if (!channel?.isTextBased()) return false;
    await channel.send({
      embeds: [
        buildDecisionLogEmbed(application, {
          adminId,
          roleId: application.status === 'accepted' ? config.memberRoleId : null,
        }),
      ],
      allowedMentions: { parse: [] },
    });
    return true;
  } catch (error) {
    logger.warn({ err: error, applicationId: application.id }, 'Не удалось записать решение в лог-канал');
    return false;
  }
}
