import { randomUUID } from 'node:crypto';
import { ChannelType, MessageFlags } from 'discord.js';
import {
  NICKNAME_REQUEST_BUTTON_ID,
  NICKNAME_REQUEST_MODAL_ID,
  buildNicknameAdminComponents,
  buildNicknameAdminEmbed,
  buildNicknameDm,
  buildNicknamePanelComponents,
  buildNicknamePanelEmbed,
  buildNicknameRequestModal,
} from '../lib/nickname-ui.js';
import { upsertChannelMessage } from '../lib/panel-message.js';

function normalizeNick(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function requireAdminChannel(interaction, config) {
  if (interaction.channelId === config.nicknameAdminChannelId) return true;
  await interaction.reply({
    content: '⛔ Решение по смене ника принимается только в админ-канале.',
    flags: MessageFlags.Ephemeral,
  });
  return false;
}

async function notifyApplicant(client, logger, application) {
  try {
    const user =
      client.users.cache?.get(application.userId) ??
      (await client.users.fetch(application.userId));
    await user.send({
      content: buildNicknameDm(application),
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.warn(
      { err: error, applicationId: application.id, userId: application.userId },
      'Не удалось отправить ЛС о смене ника',
    );
  }
}

async function refreshAdminMessage(client, logger, application) {
  try {
    const channel =
      client.channels.cache?.get(application.channelId) ??
      (await client.channels.fetch(application.channelId));
    const payload = {
      embeds: [buildNicknameAdminEmbed(application)],
      components: buildNicknameAdminComponents(application),
      allowedMentions: { parse: [] },
    };
    if (typeof channel.messages?.edit === 'function') {
      await channel.messages.edit(application.messageId, payload);
    } else {
      const message = await channel.messages.fetch(application.messageId);
      await message.edit(payload);
    }
  } catch (error) {
    logger.warn(
      { err: error, applicationId: application.id, messageId: application.messageId },
      'Не удалось обновить заявку на смену ника',
    );
  }
}

export async function ensureNicknamePanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.nicknamePanelChannelId);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    throw new Error('NICKNAME_PANEL_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = {
    embeds: [buildNicknamePanelEmbed()],
    components: buildNicknamePanelComponents(),
    allowedMentions: { parse: [] },
  };
  const meta = store.getPanel();
  const message = await upsertChannelMessage(
    channel,
    meta.panelChannelId === channel.id ? meta.panelMessageId : null,
    payload,
  );

  await store.setPanel(channel.id, message.id);
  logger.info({ messageId: message.id }, 'Панель смены ника опубликована');
}

export async function handleNicknameRequestButton(interaction, ctx) {
  if (!ctx.nicknameStore) return;
  await interaction.showModal(buildNicknameRequestModal());
}

export async function handleNicknameRequestModal(interaction, ctx) {
  const { config, client, nicknameStore, logger } = ctx;
  if (!nicknameStore) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const oldNick = normalizeNick(interaction.fields.getTextInputValue('oldNick'));
  const newNick = normalizeNick(interaction.fields.getTextInputValue('newNick'));

  if (!oldNick || !newNick) {
    await interaction.editReply({ content: '⚠️ Заполните оба ника.' });
    return;
  }
  if (oldNick.length > 32 || newNick.length > 32) {
    await interaction.editReply({ content: '⚠️ Ник не должен быть длиннее 32 символов.' });
    return;
  }
  if (oldNick === newNick) {
    await interaction.editReply({ content: '⚠️ Старый и новый ник совпадают.' });
    return;
  }
  if (nicknameStore.findPendingByUser(interaction.user.id)) {
    await interaction.editReply({ content: '⚠️ У вас уже есть заявка на смену ника на рассмотрении.' });
    return;
  }

  const adminChannel = await Promise.resolve(
    client.channels.cache?.get(config.nicknameAdminChannelId) ??
      client.channels.fetch(config.nicknameAdminChannelId).catch(() => null),
  );
  if (!adminChannel || (adminChannel.type !== ChannelType.GuildText && adminChannel.type !== ChannelType.GuildAnnouncement)) {
    await interaction.editReply({ content: '⚠️ Админ-канал заявок на ник не найден.' });
    return;
  }

  const applicationId = randomUUID();
  const draft = {
    id: applicationId,
    userId: interaction.user.id,
    userName: interaction.member?.displayName ?? interaction.user.username,
    currentNick: interaction.member?.displayName ?? interaction.user.username,
    oldNick,
    newNick,
    status: 'pending',
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedByName: null,
  };

  let message;
  try {
    message = await adminChannel.send({
      embeds: [buildNicknameAdminEmbed(draft)],
      components: buildNicknameAdminComponents(draft),
      allowedMentions: { parse: [] },
    });

    await nicknameStore.createApplication({
      id: applicationId,
      guildId: config.guildId,
      channelId: adminChannel.id,
      messageId: message.id,
      userId: interaction.user.id,
      userName: draft.userName,
      currentNick: draft.currentNick,
      oldNick,
      newNick,
    });

    logger.info({ applicationId, userId: interaction.user.id }, 'Заявка на смену ника создана');
    await interaction.editReply({
      content: `✅ Заявка на смену ника отправлена офицерам: **${oldNick} → ${newNick}**.`,
    });
  } catch (error) {
    if (message) await message.delete().catch(() => {});
    if (error.code === 'NICKNAME_PENDING') {
      await interaction.editReply({ content: '⚠️ У вас уже есть заявка на смену ника на рассмотрении.' });
      return;
    }
    logger.error({ err: error, applicationId }, 'Не удалось создать заявку на смену ника');
    await interaction.editReply({ content: '⚠️ Не удалось отправить заявку. Попробуйте позже.' });
  }
}

export async function handleNicknameAccept(interaction, ctx) {
  const { config, client, nicknameStore, logger } = ctx;
  if (!nicknameStore) return;
  if (!(await requireAdminChannel(interaction, config))) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const applicationId = interaction.customId.split(':')[2];
  const application = nicknameStore.get(applicationId);
  if (!application || application.status !== 'pending') {
    await interaction.editReply({ content: '⚠️ Заявка уже обработана или не найдена.' });
    return;
  }

  try {
    const guild =
      client.guilds.cache?.get(application.guildId) ??
      (await client.guilds.fetch(application.guildId));
    const member =
      guild.members.cache?.get(application.userId) ??
      (await guild.members.fetch(application.userId));
    await member.setNickname(
      application.newNick,
      `Смена игрового ника: ${application.oldNick} → ${application.newNick}`,
    );
  } catch (error) {
    logger.warn({ err: error, applicationId }, 'Не удалось переименовать участника');
    await interaction.editReply({
      content: '⚠️ Не удалось изменить ник. Проверьте права бота и его роль выше участника.',
    });
    return;
  }

  try {
    const { application: updated } = await nicknameStore.updateApplication(applicationId, (item) => {
      if (item.status !== 'pending') {
        throw Object.assign(new Error('Заявка уже обработана'), { code: 'ALREADY_DECIDED' });
      }
      item.status = 'accepted';
      item.decidedAt = new Date().toISOString();
      item.decidedBy = interaction.user.id;
      item.decidedByName = interaction.member?.displayName ?? interaction.user.username;
      return { changed: true };
    });

    await Promise.all([
      refreshAdminMessage(client, logger, updated),
      notifyApplicant(client, logger, updated),
    ]);
    await interaction.editReply({
      content: `✅ **${updated.userName}** переименован: **${updated.oldNick} → ${updated.newNick}**. Пользователь уведомлён.`,
    });
  } catch (error) {
    logger.error({ err: error, applicationId }, 'Ошибка сохранения заявки на смену ника');
    await interaction.editReply({
      content: '⚠️ Ник изменён, но заявку не удалось обновить. Сообщите администратору.',
    });
  }
}

export async function handleNicknameReject(interaction, ctx) {
  const { config, client, nicknameStore, logger } = ctx;
  if (!nicknameStore) return;
  if (!(await requireAdminChannel(interaction, config))) return;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const applicationId = interaction.customId.split(':')[2];
  try {
    const { application } = await nicknameStore.updateApplication(applicationId, (item) => {
      if (item.status !== 'pending') {
        throw Object.assign(new Error('Заявка уже обработана'), { code: 'ALREADY_DECIDED' });
      }
      item.status = 'rejected';
      item.decidedAt = new Date().toISOString();
      item.decidedBy = interaction.user.id;
      item.decidedByName = interaction.member?.displayName ?? interaction.user.username;
      return { changed: true };
    });

    await Promise.all([
      refreshAdminMessage(client, logger, application),
      notifyApplicant(client, logger, application),
    ]);
    await interaction.editReply({ content: `❌ Заявка **${application.newNick}** отклонена.` });
  } catch (error) {
    logger.error({ err: error, applicationId }, 'Ошибка отклонения заявки на смену ника');
    await interaction.editReply({ content: '⚠️ Не удалось отклонить заявку.' });
  }
}

export async function restoreNickname(client, config, store, logger) {
  try {
    await ensureNicknamePanel(client, config, store, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось восстановить панель смены ника');
  }
}

export { NICKNAME_REQUEST_BUTTON_ID, NICKNAME_REQUEST_MODAL_ID };
