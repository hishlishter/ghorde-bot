import { randomUUID } from 'node:crypto';
import { ChannelType, MessageFlags } from 'discord.js';
import { RchdError } from '../lib/errors.js';
import { formatReapplyDate } from '../lib/applications.js';
import { isRchdSignupOpen, nextRchdSignupOpening } from '../lib/rchd-window.js';
import {
  RCHD_SIGNUP_BUTTON_ID,
  RCHD_SIGNUP_MODAL_ID,
  RCHD_TAKE_MODAL_PREFIX,
  buildRchdAdminComponents,
  buildRchdAdminEmbed,
  buildRchdPanelComponents,
  buildRchdPanelEmbed,
  buildRchdSignupModal,
  buildRchdTakeModal,
  buildRchdDecisionDm,
  decisionLabel,
  RCHD_SIGNUP_CLASSES,
  rchdSignupClassLabel,
} from '../lib/rchd-ui.js';
import { upsertChannelMessage } from '../lib/panel-message.js';
import { aspectEmoji, aspectLabel, isRchdAspect } from '../lib/aspect-emojis.js';

async function requireAdminChannel(interaction, config) {
  if (interaction.channelId === config.rchdAdminChannelId) return true;
  await interaction.reply({
    content: '⛔ Решение по заявке принимается только в админ-канале РЧД.',
    flags: MessageFlags.Ephemeral,
  });
  return false;
}

function parseHonor(raw) {
  const normalized = String(raw ?? '').replace(/[^\d]/g, '');
  if (!normalized) return null;
  const value = Number(normalized);
  if (!Number.isSafeInteger(value) || value < 1 || value > 1_000_000_000) return null;
  return value;
}

async function notifyApplicant(client, logger, application) {
  try {
    const user = await client.users.fetch(application.userId);
    await user.send({
      content: buildRchdDecisionDm(application),
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.warn(
      { err: error, applicationId: application.id, userId: application.userId },
      'Не удалось отправить ЛС по заявке РЧД',
    );
  }
}

async function refreshAdminMessage(client, logger, application) {
  try {
    const channel = await client.channels.fetch(application.channelId);
    const message = await channel.messages.fetch(application.messageId);
    await message.edit({
      embeds: [buildRchdAdminEmbed(application)],
      components: buildRchdAdminComponents(application),
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.warn(
      { err: error, applicationId: application.id, messageId: application.messageId },
      'Не удалось обновить сообщение заявки РЧД',
    );
  }
}

export async function ensureRchdPanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.rchdPanelChannelId);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    throw new Error('RCHD_PANEL_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = {
    embeds: [buildRchdPanelEmbed()],
    components: buildRchdPanelComponents(),
    allowedMentions: { parse: [] },
  };
  const meta = store.getPanel();
  const message = await upsertChannelMessage(
    channel,
    meta.panelChannelId === channel.id ? meta.panelMessageId : null,
    payload,
  );

  await store.setPanel(channel.id, message.id);
  logger.info({ messageId: message.id }, 'Панель РЧД опубликована');
}

export async function handleRchdSignupButton(interaction, ctx) {
  if (!ctx.rchdStore) return;
  if (!isRchdSignupOpen()) {
    const opensAt = Math.floor(nextRchdSignupOpening().getTime() / 1000);
    await interaction.reply({
      content: `⏳ Запись на РЧД закрыта. Следующая запись откроется <t:${opensAt}:f> (<t:${opensAt}:R>).`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  await interaction.showModal(buildRchdSignupModal());
}

export async function handleRchdSignupModal(interaction, ctx, now = new Date()) {
  const { config, client, rchdStore, logger } = ctx;
  if (!rchdStore) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!isRchdSignupOpen(now)) {
    const opensAt = Math.floor(nextRchdSignupOpening(now).getTime() / 1000);
    await interaction.editReply({
      content: `⏳ Запись на РЧД уже закрыта. Следующая откроется <t:${opensAt}:f> (<t:${opensAt}:R>).`,
    });
    return;
  }

  const nick = interaction.fields.getTextInputValue('nick').trim();
  const honor = parseHonor(interaction.fields.getTextInputValue('honor'));
  const characterClass = interaction.fields.getStringSelectValues('characterClass')[0];
  let aspect = null;
  try {
    aspect = interaction.fields.getStringSelectValues('aspect')[0] ?? null;
  } catch {
    aspect = null;
  }
  const canTransferClass = interaction.fields.getCheckbox('canTransferClass');

  if (!nick) {
    await interaction.editReply({ content: '⚠️ Укажите ник.' });
    return;
  }
  if (!honor) {
    await interaction.editReply({ content: '⚠️ Укажите количество чести числом больше нуля.' });
    return;
  }
  if (!RCHD_SIGNUP_CLASSES.some((item) => item.key === characterClass)) {
    await interaction.editReply({ content: '⚠️ Выберите класс.' });
    return;
  }
  if (!isRchdAspect(aspect)) {
    await interaction.editReply({ content: '⚠️ Выберите аспект.' });
    return;
  }
  if (rchdStore.findActiveByUser(interaction.user.id)) {
    await interaction.editReply({
      content: '⚠️ У вас уже есть заявка на РЧД в текущем списке.',
    });
    return;
  }

  const reapplyAvailableAt = rchdStore.getReapplyCooldown(interaction.user.id);
  if (reapplyAvailableAt) {
    await interaction.editReply({
      content: `⏳ Повторную заявку на РЧД можно подать после ${formatReapplyDate(
        reapplyAvailableAt,
      )} (МСК).`,
    });
    return;
  }

  const adminChannel = await client.channels.fetch(config.rchdAdminChannelId).catch(() => null);
  if (!adminChannel || (adminChannel.type !== ChannelType.GuildText && adminChannel.type !== ChannelType.GuildAnnouncement)) {
    await interaction.editReply({ content: '⚠️ Админ-канал РЧД не найден или не является текстовым.' });
    return;
  }

  const applicationId = randomUUID();
  const draft = {
    id: applicationId,
    nick,
    honor,
    characterClass,
    aspect,
    canTransferClass,
    userId: interaction.user.id,
    status: 'pending',
    decision: null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedByName: null,
  };

  let message;
  try {
    message = await adminChannel.send({
      embeds: [buildRchdAdminEmbed(draft)],
      components: buildRchdAdminComponents(draft),
      allowedMentions: { parse: [] },
    });

    const application = await rchdStore.createApplication({
      id: applicationId,
      guildId: config.guildId,
      channelId: adminChannel.id,
      messageId: message.id,
      userId: interaction.user.id,
      userName: interaction.member?.displayName ?? interaction.user.username,
      nick,
      honor,
      characterClass,
      aspect,
      canTransferClass,
    });

    logger.info({ applicationId: application.id, userId: application.userId }, 'Заявка РЧД создана');
    await interaction.editReply({
      content: `✅ Заявка на РЧД отправлена офицерам. Ник: **${nick}**, класс: **${rchdSignupClassLabel(
        characterClass,
      )}**, аспект: ${aspectEmoji(aspect)} **${aspectLabel(aspect)}**, честь: **${honor.toLocaleString('ru-RU')}**.`,
    });
  } catch (error) {
    if (message) await message.delete().catch(() => {});
    if (error.code === 'RCHD_PENDING') {
      await interaction.editReply({
        content: '⚠️ У вас уже есть заявка на РЧД в текущем списке.',
      });
      return;
    }
    if (error.code === 'RCHD_REAPPLY_COOLDOWN') {
      await interaction.editReply({
        content: `⏳ Повторную заявку на РЧД можно подать после ${formatReapplyDate(
          error.availableAt,
        )} (МСК).`,
      });
      return;
    }
    logger.error({ err: error, applicationId }, 'Не удалось создать заявку РЧД');
    await interaction.editReply({ content: '⚠️ Не удалось отправить заявку. Попробуйте позже.' });
  }
}

export async function handleRchdTakeButton(interaction, ctx) {
  const { config, rchdStore } = ctx;
  if (!rchdStore) return;
  if (!(await requireAdminChannel(interaction, config))) return;

  const applicationId = interaction.customId.split(':')[2];
  const application = rchdStore.get(applicationId);
  if (!application || application.status !== 'pending') {
    await interaction.reply({
      content: '⚠️ Заявка уже обработана или не найдена.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.showModal(buildRchdTakeModal(application));
}

export async function handleRchdTakeModal(interaction, ctx) {
  const { config, client, rchdStore, logger } = ctx;
  if (!rchdStore) return;
  if (!(await requireAdminChannel(interaction, config))) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const applicationId = interaction.customId.slice(RCHD_TAKE_MODAL_PREFIX.length);
  const decision = interaction.fields.getRadioGroup('format', true);
  if (decision !== 'honor' && decision !== 'full') {
    await interaction.editReply({ content: '⚠️ Выберите формат участия.' });
    return;
  }

  try {
    const { application } = await rchdStore.updateApplication(applicationId, (item) => {
      if (item.status !== 'pending') {
        throw new RchdError('Заявка уже обработана.', 'ALREADY_DECIDED');
      }
      item.status = 'accepted';
      item.decision = decision;
      item.decidedAt = new Date().toISOString();
      item.decidedBy = interaction.user.id;
      item.decidedByName = interaction.member?.displayName ?? interaction.user.username;
      return { changed: true };
    });

    await refreshAdminMessage(client, logger, application);
    await interaction.editReply({
      content: `✅ Заявка **${application.nick}** принята: **${decisionLabel(decision)}**.${
        decision === 'honor'
          ? '\nРоль «РЧестьД» будет выдана после добавления в список РЧД.'
          : ''
      }`,
    });
  } catch (error) {
    if (error instanceof RchdError) {
      await interaction.editReply({ content: `⚠️ ${error.message}` });
      return;
    }
    logger.error({ err: error, applicationId }, 'Ошибка принятия заявки РЧД');
    await interaction.editReply({ content: '⚠️ Не удалось принять заявку.' });
  }
}

export async function handleRchdRejectButton(interaction, ctx) {
  const { config, client, rchdStore, logger } = ctx;
  if (!rchdStore) return;
  if (!(await requireAdminChannel(interaction, config))) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const applicationId = interaction.customId.split(':')[2];
  try {
    const { application } = await rchdStore.updateApplication(applicationId, (item) => {
      if (item.status !== 'pending') {
        throw new RchdError('Заявка уже обработана.', 'ALREADY_DECIDED');
      }
      item.status = 'rejected';
      item.decidedAt = new Date().toISOString();
      item.decidedBy = interaction.user.id;
      item.decidedByName = interaction.member?.displayName ?? interaction.user.username;
      return { changed: true };
    });

    await refreshAdminMessage(client, logger, application);
    await notifyApplicant(client, logger, application);
    await interaction.editReply({ content: `❌ Заявка **${application.nick}** отклонена. Пользователь уведомлён.` });
  } catch (error) {
    if (error instanceof RchdError) {
      await interaction.editReply({ content: `⚠️ ${error.message}` });
      return;
    }
    logger.error({ err: error, applicationId }, 'Ошибка отклонения заявки РЧД');
    await interaction.editReply({ content: '⚠️ Не удалось отклонить заявку.' });
  }
}

export async function restoreRchd(client, config, rchdStore, logger) {
  try {
    await ensureRchdPanel(client, config, rchdStore, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось восстановить панель РЧД');
  }
}

export { RCHD_SIGNUP_BUTTON_ID, RCHD_SIGNUP_MODAL_ID, RCHD_TAKE_MODAL_PREFIX };
