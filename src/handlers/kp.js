import { randomUUID } from 'node:crypto';
import { ChannelType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import {
  KP_CREATE_BUTTON_ID,
  KP_CREATE_MODAL_ID,
  KP_ADMIN_BUTTON_ID,
  KP_ADMIN_SELECT_ID,
  KP_EDIT_MODAL_PREFIX,
  KP_MY_BUTTON_ID,
  KP_TRANSFER_PREFIX,
  KP_TRANSFER_SELECT_PREFIX,
  buildKpAdminSelect,
  buildKpComponents,
  buildKpCreateModal,
  buildKpDeleteConfirm,
  buildKpEditModal,
  buildKpEmbed,
  buildKpMyPanelComponents,
  buildKpMyPanelEmbed,
  buildKpPanelComponents,
  buildKpPanelEmbed,
  buildKpPersonalCard,
  buildKpTransferSelect,
} from '../lib/kp-ui.js';
import { formatReapplyDate } from '../lib/applications.js';
import {
  KP_DELETE_COOLDOWN_MS,
  findMembershipConflicts,
} from '../lib/kp-store.js';
import { refreshMemberCache } from '../lib/member-cache.js';
import { upsertChannelMessage } from '../lib/panel-message.js';

async function requireKpChannel(interaction, config) {
  if (
    interaction.channelId === config.kpChannelId ||
    interaction.channelId === config.kpMyChannelId
  ) {
    return true;
  }
  await interaction.reply({
    content: '⛔ Управлять КП можно только в каналах составов и «моя-кп».',
    flags: MessageFlags.Ephemeral,
  });
  return false;
}

function canManage(interaction, group) {
  if (interaction.user.id === group.ownerId) return true;
  return isKpAdmin(interaction);
}

function isKpAdmin(interaction) {
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages),
  );
}

function personalPayload(group, interaction) {
  return {
    ...buildKpPersonalCard(group, {
      isAdmin: isKpAdmin(interaction),
      isOwner: Boolean(group && group.ownerId === interaction.user.id),
    }),
    allowedMentions: { parse: [] },
  };
}

function selectedMemberIds(interaction, ownerId) {
  return [...interaction.fields.getSelectedUsers('members', true).values()]
    .filter((user) => !user.bot && user.id !== ownerId)
    .map((user) => user.id);
}

function groupName(interaction) {
  const name = interaction.fields.getTextInputValue('name').trim();
  if (!name || name.length > 80) return null;
  return name;
}

function conflictMessage(conflicts) {
  const seen = new Set();
  const lines = [];
  for (const conflict of conflicts) {
    const key = `${conflict.userId}:${conflict.groupId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(
      `${lines.length + 1}. <@${conflict.userId}> уже в КП «${conflict.groupName}»`,
    );
  }
  return `⚠️ Нельзя добавить: игрок уже состоит в другой КП.\n${lines.join('\n')}`;
}

async function postGroup(client, config, logger, group) {
  const channel = await client.channels.fetch(config.kpChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('KP_CHANNEL_ID должен указывать на текстовый канал');
  }
  return channel.send({
    embeds: [buildKpEmbed(group)],
    components: buildKpComponents(group),
    allowedMentions: { parse: [] },
  });
}

async function createKpVoice(guild, config, role, group) {
  return guild.channels.create({
    name: group.name,
    type: ChannelType.GuildVoice,
    parent: config.kpVoiceCategoryId || undefined,
    permissionOverwrites: [
      {
        id: guild.id,
        deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      {
        id: role.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
      },
      {
        id: guild.members.me.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.MoveMembers,
        ],
      },
    ],
    reason: `Голосовой канал КП «${group.name}»`,
  });
}

async function syncKpRoles(guild, role, group, logger) {
  const ids = new Set([group.ownerId, ...group.memberIds]);
  await Promise.all(
    [...ids].map(async (userId) => {
      try {
        const member =
          guild.members.cache?.get(userId) ?? (await guild.members.fetch(userId));
        if (!member.roles.cache.has(role.id)) {
          await member.roles.add(role, `Участник КП «${group.name}»`);
        }
      } catch (error) {
        logger.warn({ err: error, userId, roleId: role.id }, 'Не удалось выдать роль КП');
      }
    }),
  );
}

async function ensureKpAssets(client, config, group, logger) {
  const guild =
    client.guilds.cache?.get(config.guildId) ?? (await client.guilds.fetch(config.guildId));
  let role = group.roleId
    ? guild.roles.cache?.get(group.roleId) ??
      (await guild.roles.fetch(group.roleId).catch(() => null))
    : null;
  let roleCreated = false;
  if (!role) {
    role = await guild.roles.create({
      name: group.name,
      colors: { primaryColor: 0x9b59b6 },
      hoist: false,
      mentionable: false,
      permissions: [],
      reason: `Роль КП «${group.name}»`,
    });
    roleCreated = true;
  } else if (role.name !== group.name) {
    await role.setName(group.name, 'Переименование КП');
  }

  let voice = group.voiceChannelId
    ? guild.channels.cache?.get(group.voiceChannelId) ??
      (await guild.channels.fetch(group.voiceChannelId).catch(() => null))
    : null;
  let voiceCreated = false;
  if (!voice || voice.type !== ChannelType.GuildVoice) {
    voice = await createKpVoice(guild, config, role, group);
    voiceCreated = true;
  } else if (voice.name !== group.name) {
    await voice.setName(group.name, 'Переименование КП');
  }

  // Права на голосовой канал уже заданы при его создании. Если роль и канал
  // существовали, их id не менялись — перезаписывать права не нужно.
  const needsOverwriteSync = roleCreated && !voiceCreated;
  await Promise.all([
    syncKpRoles(guild, role, group, logger),
    needsOverwriteSync
      ? voice.permissionOverwrites
          .set([
            {
              id: guild.id,
              deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
            },
            {
              id: role.id,
              allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
            },
            {
              id: guild.members.me.id,
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.Connect,
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.MoveMembers,
              ],
            },
          ])
          .catch(() => {})
      : Promise.resolve(),
  ]);
  return { role, voice };
}

async function deleteKpAssets(client, config, group, logger) {
  const guild = await client.guilds.fetch(config.guildId).catch(() => null);
  if (!guild) return;
  if (group.voiceChannelId) {
    const voice = await guild.channels.fetch(group.voiceChannelId).catch(() => null);
    await voice?.delete('Удаление КП').catch((error) => {
      logger.warn({ err: error, channelId: group.voiceChannelId }, 'Не удалось удалить голосовой канал КП');
    });
  }
  if (group.roleId) {
    const role = await guild.roles.fetch(group.roleId).catch(() => null);
    await role?.delete('Удаление КП').catch((error) => {
      logger.warn({ err: error, roleId: group.roleId }, 'Не удалось удалить роль КП');
    });
  }
}

function panelPayload() {
  return {
    embeds: [buildKpPanelEmbed()],
    components: buildKpPanelComponents(),
    allowedMentions: { parse: [] },
  };
}

let panelMoveQueue = Promise.resolve();

/**
 * Переставляет панель вниз: отправляет новую и удаляет старую.
 * Discord не позволяет закрепить сообщение внизу навсегда, но после
 * создания/удаления КП кнопка снова окажется под составами.
 */
export function moveKpPanelToBottom(client, config, store, logger) {
  const run = panelMoveQueue.then(async () => {
    const channel = await client.channels.fetch(config.kpChannelId);
    if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
      throw new Error('KP_CHANNEL_ID должен указывать на текстовый канал');
    }

    const meta = store.getPanel();
    let oldMessage = null;
    if (meta.panelMessageId && meta.panelChannelId === channel.id) {
      try {
        oldMessage = await channel.messages.fetch(meta.panelMessageId);
      } catch (error) {
        if (Number(error?.code) !== 10008) throw error;
      }
    }

    const message = await channel.send(panelPayload());
    await store.setPanel(channel.id, message.id);
    if (oldMessage) await oldMessage.delete().catch(() => {});
    logger.info({ messageId: message.id }, 'Панель КП перемещена вниз');
  });

  panelMoveQueue = run.catch(() => {});
  return run;
}

export async function ensureKpPanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.kpChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('KP_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = panelPayload();
  const meta = store.getPanel();
  const message = await upsertChannelMessage(
    channel,
    meta.panelChannelId === channel.id ? meta.panelMessageId : null,
    payload,
  );

  await store.setPanel(channel.id, message.id);
  logger.info({ messageId: message.id }, 'Панель КП опубликована');
}

export async function ensureKpMyPanel(client, config, store, logger) {
  if (!config.kpMyChannelId) return;

  const channel = await client.channels.fetch(config.kpMyChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('KP_MY_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = {
    embeds: [buildKpMyPanelEmbed()],
    components: buildKpMyPanelComponents(),
    allowedMentions: { parse: [] },
  };
  const meta = store.getPanel();
  const message = await upsertChannelMessage(
    channel,
    meta.myPanelChannelId === channel.id ? meta.myPanelMessageId : null,
    payload,
  );

  await store.setMyPanel(channel.id, message.id);
  logger.info({ messageId: message.id }, 'Панель «Моя КП» опубликована');
}

export async function handleKpMyButton(interaction, ctx) {
  const { kpStore } = ctx;
  if (!kpStore) return;

  const group = kpStore.findByMember(interaction.user.id);
  await interaction.reply({
    ...personalPayload(group, interaction),
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleKpAdminButton(interaction, ctx) {
  const { kpStore } = ctx;
  if (!kpStore) return;
  if (!isKpAdmin(interaction)) {
    await interaction.reply({
      content: '⛔ Управление КП доступно администраторам.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const groups = kpStore.list();
  if (groups.length === 0) {
    await interaction.reply({
      content: 'Сейчас нет созданных КП.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    content: 'Выберите КП для управления:',
    components: buildKpAdminSelect(groups),
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleKpAdminSelect(interaction, ctx) {
  const { kpStore } = ctx;
  if (!kpStore) return;
  if (!isKpAdmin(interaction)) {
    await interaction.update({ content: '⛔ Нет доступа.', components: [] });
    return;
  }

  const group = kpStore.get(interaction.values[0]);
  if (!group) {
    await interaction.update({ content: '⚠️ КП не найдена.', components: [] });
    return;
  }

  await interaction.update({
    ...buildKpPersonalCard(group, { isAdmin: true, isOwner: false }),
    allowedMentions: { parse: [] },
  });
}

export async function handleKpTransferButton(interaction, ctx) {
  const { config, client, kpStore, logger } = ctx;
  if (!kpStore) return;
  if (!(await requireKpChannel(interaction, config))) return;

  const groupId = interaction.customId.slice(KP_TRANSFER_PREFIX.length);
  const group = kpStore.get(groupId);
  if (!group) {
    await interaction.reply({ content: '⚠️ КП не найдена.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!canManage(interaction, group)) {
    await interaction.reply({
      content: '⛔ Передать корону может только лидер или администратор.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (group.memberIds.length === 0) {
    await interaction.reply({
      content: '⚠️ В КП нет участников, которым можно передать корону.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferUpdate();
  await refreshMemberCache(client, config, logger);
  const guild = await client.guilds.fetch(config.guildId);
  const names = {};
  for (const id of group.memberIds) {
    const member = await guild.members.fetch(id).catch(() => null);
    if (member && !member.user.bot) names[id] = member.displayName;
  }
  const candidates = group.memberIds.filter((id) => names[id]);
  if (candidates.length === 0) {
    await interaction.editReply({
      content: '⚠️ Не удалось найти участников КП на сервере.',
      embeds: [],
      components: [],
    });
    return;
  }

  await interaction.editReply({
    content: '👑 Выберите нового лидера КП:',
    embeds: [],
    components: buildKpTransferSelect({ ...group, memberIds: candidates }, names),
  });
}

export async function handleKpTransferSelect(interaction, ctx) {
  const { config, client, kpStore, logger } = ctx;
  if (!kpStore) return;
  if (!(await requireKpChannel(interaction, config))) return;

  const groupId = interaction.customId.slice(KP_TRANSFER_SELECT_PREFIX.length);
  const group = kpStore.get(groupId);
  if (!group) {
    await interaction.update({ content: '⚠️ КП не найдена.', components: [] });
    return;
  }
  if (!canManage(interaction, group)) {
    await interaction.update({ content: '⛔ Нет прав на передачу КП.', components: [] });
    return;
  }

  const newOwnerId = interaction.values[0];
  if (!newOwnerId || !group.memberIds.includes(newOwnerId) || newOwnerId === group.ownerId) {
    await interaction.update({ content: '⚠️ Выберите участника КП.', components: [] });
    return;
  }

  await interaction.deferUpdate();

  try {
    const oldOwnerId = group.ownerId;
    const { group: updated } = await kpStore.updateGroup(groupId, (draft) => {
      draft.memberIds = draft.memberIds.filter((id) => id !== newOwnerId);
      if (!draft.memberIds.includes(oldOwnerId)) draft.memberIds.push(oldOwnerId);
      draft.ownerId = newOwnerId;
      draft.updatedAt = new Date().toISOString();
      return { changed: true };
    });

    const channel = await client.channels.fetch(updated.channelId).catch(() => null);
    const message = await channel?.messages.fetch(updated.messageId).catch(() => null);
    if (message) {
      await message.edit({
        embeds: [buildKpEmbed(updated)],
        components: buildKpComponents(updated),
        allowedMentions: { parse: [] },
      });
    }

    const newOwner = await client.users.fetch(newOwnerId).catch(() => null);
    await newOwner
      ?.send({
        content: `👑 Вам передали корону КП «${updated.name}». Теперь вы лидер.`,
      })
      .catch(() => {});

    logger.info({ groupId, oldOwnerId, newOwnerId }, 'Корона КП передана');
    await interaction.editReply(personalPayload(updated, interaction));
  } catch (error) {
    logger.error({ err: error, groupId }, 'Не удалось передать корону КП');
    await interaction.editReply({
      content: '⚠️ Не удалось передать корону КП.',
      embeds: [],
      components: [],
    });
  }
}

export async function handleKpCreateButton(interaction, ctx) {
  if (!ctx.kpStore) return;
  await interaction.showModal(buildKpCreateModal(ctx.config.kpMaxMembers));
}

export async function handleKpLeaveButton(interaction, ctx) {
  const { config, client, kpStore, logger } = ctx;
  if (!kpStore) return;
  if (!(await requireKpChannel(interaction, config))) return;

  await interaction.deferUpdate();

  const group = kpStore.findByMember(interaction.user.id);
  if (!group) {
    await interaction.followUp({
      content: 'Вы не состоите в КП.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (group.ownerId === interaction.user.id) {
    await interaction.followUp({
      content: 'Вы лидер КП. Лидер не может покинуть КП — удалите её или передайте лидерство.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    const guild = await client.guilds.fetch(config.guildId);
    const member = await guild.members.fetch(interaction.user.id);
    if (group.roleId) {
      const role = await guild.roles.fetch(group.roleId).catch(() => null);
      if (role) {
        await member.roles.remove(role, `Выход из КП «${group.name}»`).catch((error) => {
          logger.warn({ err: error, userId: member.id }, 'Не удалось снять роль КП');
        });
      }
    }
    if (member.voice?.channelId && member.voice.channelId === group.voiceChannelId) {
      await member.voice.disconnect('Выход из КП').catch(() => {});
    }

    const { group: updated } = await kpStore.updateGroup(group.id, (draft) => {
      draft.memberIds = draft.memberIds.filter((id) => id !== interaction.user.id);
      draft.updatedAt = new Date().toISOString();
      return { changed: true };
    });

    const channel = await client.channels.fetch(updated.channelId).catch(() => null);
    const message = await channel?.messages.fetch(updated.messageId).catch(() => null);
    if (message) {
      await message.edit({
        embeds: [buildKpEmbed(updated)],
        components: buildKpComponents(updated),
        allowedMentions: { parse: [] },
      });
    }

    logger.info({ groupId: group.id, userId: interaction.user.id }, 'Игрок покинул КП');
    await interaction.editReply(personalPayload(null, interaction));
  } catch (error) {
    logger.error({ err: error, groupId: group.id }, 'Не удалось выйти из КП');
    await interaction.followUp({
      content: '⚠️ Не удалось покинуть КП.',
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleKpCreateModal(interaction, ctx) {
  const { config, client, kpStore, logger } = ctx;
  if (!kpStore) return;

  await interaction.deferUpdate();

  const cooldown = kpStore.getCooldown(interaction.user.id);
  if (cooldown) {
    await interaction.followUp({
      content: `⏳ КП была удалена администратором. Новую можно создать после ${formatReapplyDate(
        cooldown,
      )} (МСК).`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const existing = kpStore.findByOwner(interaction.user.id);
  if (existing) {
    const existingChannel = await client.channels
      .fetch(existing.channelId)
      .catch(() => null);
    const existingMessage = await existingChannel?.messages
      .fetch(existing.messageId)
      .catch(() => null);
    if (existingMessage) {
      await interaction.followUp({
        content: '⚠️ У вас уже есть КП. Отредактируйте её.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await kpStore.removeGroup(existing.id);
  }

  const name = groupName(interaction);
  if (!name) {
    await interaction.followUp({
      content: '⚠️ Укажите название КП до 80 символов.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const memberIds = selectedMemberIds(interaction, interaction.user.id);
  if (memberIds.length === 0 || memberIds.length > config.kpMaxMembers) {
    await interaction.followUp({
      content: `⚠️ Выберите от 1 до ${config.kpMaxMembers} тиммейтов (без себя).`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const conflicts = kpStore.getConflicts([interaction.user.id, ...memberIds]);
  if (conflicts.length > 0) {
    await interaction.followUp({
      content: conflictMessage(conflicts),
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const group = {
    id: randomUUID(),
    name,
    ownerId: interaction.user.id,
    memberIds,
    channelId: config.kpChannelId,
  };

  let message;
  let assets = null;
  try {
    assets = await ensureKpAssets(client, config, group, logger);
    group.roleId = assets.role.id;
    group.voiceChannelId = assets.voice.id;
    message = await postGroup(client, config, logger, group);
    await kpStore.createGroup({
      id: group.id,
      name: group.name,
      ownerId: group.ownerId,
      memberIds,
      channelId: config.kpChannelId,
      messageId: message.id,
      roleId: group.roleId,
      voiceChannelId: group.voiceChannelId,
    });

    logger.info(
      { groupId: group.id, ownerId: group.ownerId, roleId: group.roleId, voiceChannelId: group.voiceChannelId },
      'КП создана',
    );
    await interaction.editReply(personalPayload(group, interaction));
  } catch (error) {
    if (message) await message.delete().catch(() => {});
    if (assets) await deleteKpAssets(client, config, group, logger);
    if (error.code === 'KP_EXISTS') {
      await interaction.followUp({
        content: '⚠️ У вас уже есть КП.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (error.code === 'KP_MEMBERSHIP_CONFLICT') {
      await interaction.followUp({
        content: conflictMessage(error.conflicts ?? []),
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    logger.error({ err: error, groupId: group.id }, 'Не удалось создать КП');
    await interaction.followUp({
      content: '⚠️ Не удалось создать КП. Проверьте права бота.',
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleKpEditButton(interaction, ctx) {
  const { config, kpStore } = ctx;
  if (!kpStore) return;
  if (!(await requireKpChannel(interaction, config))) return;

  const groupId = interaction.customId.split(':')[2];
  const group = kpStore.get(groupId);
  if (!group) {
    await interaction.reply({ content: '⚠️ КП не найдена.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!canManage(interaction, group)) {
    await interaction.reply({
      content: '⛔ Редактировать эту КП может только её лидер или администратор.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.showModal(buildKpEditModal(group, config.kpMaxMembers));
}

export async function handleKpEditModal(interaction, ctx) {
  const { config, client, kpStore, logger } = ctx;
  if (!kpStore) return;
  if (!(await requireKpChannel(interaction, config))) return;

  await interaction.deferUpdate();

  const groupId = interaction.customId.slice(KP_EDIT_MODAL_PREFIX.length);
  const group = kpStore.get(groupId);
  if (!group) {
    await interaction.followUp({
      content: '⚠️ КП не найдена.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!canManage(interaction, group)) {
    await interaction.followUp({
      content: '⛔ Нет прав на редактирование этой КП.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const name = groupName(interaction);
  if (!name) {
    await interaction.followUp({
      content: '⚠️ Укажите название КП до 80 символов.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const memberIds = selectedMemberIds(interaction, group.ownerId);
  if (memberIds.length === 0 || memberIds.length > config.kpMaxMembers) {
    await interaction.followUp({
      content: `⚠️ Выберите от 1 до ${config.kpMaxMembers} тиммейтов (без лидера).`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const conflicts = kpStore.getConflicts(memberIds, groupId);
  if (conflicts.length > 0) {
    await interaction.followUp({
      content: conflictMessage(conflicts),
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    const nextGroup = { ...group, name, memberIds };
    const assets = await ensureKpAssets(client, config, nextGroup, logger);
    const removed = group.memberIds.filter((id) => !memberIds.includes(id));
    await Promise.all(
      removed.map(async (userId) => {
        try {
          const member =
            assets.role.guild.members.cache?.get(userId) ??
            (await assets.role.guild.members.fetch(userId));
          await member.roles.remove(assets.role, `Исключён из КП «${name}»`);
        } catch (error) {
          logger.warn({ err: error, userId, roleId: assets.role.id }, 'Не удалось снять роль КП');
        }
      }),
    );

    const { group: updated } = await kpStore.updateGroup(groupId, (draft, groups) => {
      const caught = findMembershipConflicts(groups, memberIds, groupId);
      if (caught.length > 0) {
        throw Object.assign(
          new Error('Игрок уже состоит в другой КП'),
          { code: 'KP_MEMBERSHIP_CONFLICT', conflicts: caught },
        );
      }
      draft.name = name;
      draft.memberIds = memberIds;
      draft.roleId = assets.role.id;
      draft.voiceChannelId = assets.voice.id;
      draft.updatedAt = new Date().toISOString();
      return { changed: true };
    });

    const channel =
      client.channels.cache?.get(updated.channelId) ??
      (await client.channels.fetch(updated.channelId));
    const messagePayload = {
      embeds: [buildKpEmbed(updated)],
      components: buildKpComponents(updated),
      allowedMentions: { parse: [] },
    };
    if (typeof channel.messages?.edit === 'function') {
      await channel.messages.edit(updated.messageId, messagePayload);
    } else {
      const message = await channel.messages.fetch(updated.messageId);
      await message.edit(messagePayload);
    }

    await interaction.editReply(personalPayload(updated, interaction));
  } catch (error) {
    if (error.code === 'KP_MEMBERSHIP_CONFLICT') {
      await interaction.followUp({
        content: conflictMessage(error.conflicts ?? []),
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    logger.error({ err: error, groupId }, 'Не удалось обновить КП');
    await interaction.followUp({
      content: '⚠️ Не удалось обновить КП.',
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleKpDeleteButton(interaction, ctx) {
  const { config, kpStore } = ctx;
  if (!kpStore) return;
  if (!(await requireKpChannel(interaction, config))) return;

  const groupId = interaction.customId.split(':')[2];
  const group = kpStore.get(groupId);
  if (!group) {
    await interaction.reply({ content: '⚠️ КП не найдена.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!canManage(interaction, group)) {
    await interaction.reply({
      content: '⛔ Удалить эту КП может только её лидер или администратор.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.update({
    content: `Удалить КП «${group.name}»?`,
    components: buildKpDeleteConfirm(group),
    allowedMentions: { parse: [] },
  });
}

export async function handleKpDeleteConfirm(interaction, ctx) {
  const { config, client, kpStore, logger } = ctx;
  if (!kpStore) return;
  if (!(await requireKpChannel(interaction, config))) return;

  await interaction.deferUpdate();

  const groupId = interaction.customId.split(':')[2];
  const group = kpStore.get(groupId);
  if (!group) {
    await interaction.editReply(personalPayload(null, interaction));
    return;
  }
  if (!canManage(interaction, group)) {
    await interaction.followUp({
      content: '⛔ Нет прав на удаление.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    const channel = await client.channels.fetch(group.channelId).catch(() => null);
    const message = await channel?.messages.fetch(group.messageId).catch(() => null);
    await message?.delete().catch(() => {});
    await deleteKpAssets(client, config, group, logger);
    if (group.ownerId !== interaction.user.id) {
      await kpStore.setCooldown(group.ownerId, Date.now() + KP_DELETE_COOLDOWN_MS);
    }
    await kpStore.removeGroup(groupId);
    logger.info({ groupId, ownerId: group.ownerId }, 'КП удалена');
    await interaction.editReply(personalPayload(null, interaction));
  } catch (error) {
    logger.error({ err: error, groupId }, 'Не удалось удалить КП');
    await interaction.editReply(personalPayload(group, interaction));
    await interaction.followUp({
      content: '⚠️ Не удалось удалить КП.',
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleKpDeleteCancel(interaction, ctx) {
  const { kpStore } = ctx;
  if (!kpStore) return;
  const groupId = interaction.customId.split(':')[2];
  const group = kpStore.get(groupId);
  if (!group) {
    await interaction.update({ content: 'Удаление отменено.', components: [] });
    return;
  }
  await interaction.update(personalPayload(group, interaction));
}

async function removeKpWithMissingMessage(client, config, store, logger, group, error) {
  await deleteKpAssets(client, config, group, logger);
  await store.removeGroup(group.id);
  logger.warn(
    { err: error, groupId: group.id },
    'Сообщение КП не найдено, запись и роль/канал удалены',
  );
}

export async function refreshKpMessages(client, config, store, logger) {
  for (const group of store.list()) {
    let channel;
    let message;
    try {
      channel = await client.channels.fetch(group.channelId);
      message = await channel.messages.fetch(group.messageId);
    } catch (error) {
      if (Number(error?.code) === 10008) {
        await removeKpWithMissingMessage(client, config, store, logger, group, error);
      } else {
        // Сетевой сбой или таймаут не повод удалять КП: попробуем в следующий раз.
        logger.warn(
          { err: error, groupId: group.id },
          'Не удалось получить сообщение КП, запись сохранена',
        );
      }
      continue;
    }

    try {
      await message.edit({
        content: null,
        embeds: [buildKpEmbed(group)],
        components: buildKpComponents(group),
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      if (Number(error?.code) === 10008) {
        await removeKpWithMissingMessage(client, config, store, logger, group, error);
      } else {
        logger.warn(
          { err: error, groupId: group.id },
          'Не удалось обновить сообщение КП, запись сохранена',
        );
      }
    }
  }
}

export async function handleKpMessageDelete(message, ctx) {
  if (!ctx.kpStore) return;
  const group = ctx.kpStore.findByMessageId(message.id);
  if (!group) return;
  await deleteKpAssets(ctx.client, ctx.config, group, ctx.logger);
  await ctx.kpStore.removeGroup(group.id);
  ctx.logger.info({ groupId: group.id }, 'КП удалена вместе с сообщением');
}

export async function restoreKp(client, config, store, logger) {
  try {
    await ensureKpMyPanel(client, config, store, logger);
    const cleanup = await store.cleanupMembershipConflicts();
    if (cleanup.removed.length > 0) {
      logger.info(
        { removed: cleanup.removed.length },
        'Удалены дубли участников в КП',
      );
    }

    for (const group of store.list()) {
      if (!group.roleId && !group.voiceChannelId) continue;
      try {
        const assets = await ensureKpAssets(client, config, group, logger);
        await store.updateGroup(group.id, (draft) => {
          draft.roleId = assets.role.id;
          draft.voiceChannelId = assets.voice.id;
          return { changed: true };
        });
      } catch (error) {
        logger.error({ err: error, groupId: group.id }, 'Не удалось восстановить роль/канал КП');
      }
    }

    await refreshKpMessages(client, config, store, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось восстановить панель КП');
  }
}

export { KP_CREATE_BUTTON_ID, KP_CREATE_MODAL_ID, KP_EDIT_MODAL_PREFIX };
