import { ChannelType, PermissionFlagsBits } from 'discord.js';

const creating = new Set();

export function formatVoiceName(template, member) {
  const display = String(member?.displayName ?? member?.user?.username ?? 'Игрок')
    .replace(/[\r\n\t]/g, ' ')
    .trim();
  const name = String(template ?? '🔊 {name}')
    .replaceAll('{name}', display)
    .replace(/[\r\n\t]/g, ' ')
    .trim()
    .slice(0, 100);
  return name || '🔊 Личный канал';
}

async function findTempChannel(client, store, channelId) {
  const entry = store.list().find((item) => item.channelId === channelId);
  if (!entry) return null;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel) {
    await store.remove(channelId);
    return null;
  }
  return { entry, channel };
}

async function deleteTempChannel(client, store, logger, channelId, reason) {
  const found = await findTempChannel(client, store, channelId);
  if (!found) return;

  try {
    await found.channel.delete(reason);
  } catch (error) {
    logger.warn({ err: error, channelId }, 'Не удалось удалить временный голосовой канал');
  } finally {
    await store.remove(channelId);
  }
}

export function tempChannelOverwrites({
  guildId,
  ownerId,
  botId,
  memberRoleId,
  guestRoleId,
}) {
  const overwrites = [
    {
      id: guildId,
      deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
    },
    {
      id: ownerId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.MoveMembers,
      ],
    },
    {
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.MoveMembers,
      ],
    },
  ];

  if (memberRoleId) {
    overwrites.push({
      id: memberRoleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.MoveMembers,
      ],
    });
  }

  if (guestRoleId) {
    overwrites.push({
      id: guestRoleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect],
    });
  }

  return overwrites;
}

async function applyTempChannelOverwrites(guild, channel, config, ownerId) {
  await channel.permissionOverwrites.set(
    tempChannelOverwrites({
      guildId: guild.id,
      ownerId,
      botId: guild.members.me?.id ?? guild.client.user.id,
      memberRoleId: config.memberRoleId,
      guestRoleId: config.guestRoleId,
    }),
    'Настройка доступа к личному голосовому каналу',
  );
}

async function transferOrDeleteTempChannel(
  client,
  config,
  store,
  logger,
  entry,
  channel,
  oldOwnerId,
) {
  const candidates = channel.members.filter(
    (member) => !member.user.bot && member.id !== oldOwnerId,
  );
  const nextOwner =
    (config.guestRoleId
      ? candidates.find((member) => !member.roles.cache.has(config.guestRoleId))
      : null) ??
    candidates.first() ??
    null;

  if (!nextOwner) {
    await deleteTempChannel(
      client,
      store,
      logger,
      channel.id,
      'В личном канале не осталось участников',
    );
    return;
  }

  try {
    await channel.permissionOverwrites.edit(nextOwner.id, {
      ViewChannel: true,
      Connect: true,
      ManageChannels: true,
      MoveMembers: true,
    });
    if (oldOwnerId !== nextOwner.id) {
      await channel.permissionOverwrites.delete(oldOwnerId).catch(() => {});
    }
    await store.updateOwner(channel.id, nextOwner.id);
    logger.info(
      { channelId: channel.id, oldOwnerId, newOwnerId: nextOwner.id },
      'Владелец голосового канала передан оставшемуся участнику',
    );
  } catch (error) {
    logger.warn(
      { err: error, channelId: channel.id, ownerId: entry.ownerId },
      'Не удалось передать голосовой канал',
    );
  }
}

async function createTempChannel(client, config, store, logger, state) {
  const member = state.member;
  if (!member || member.user.bot) return;
  if (config.guestRoleId && member.roles.cache.has(config.guestRoleId)) return;
  if (creating.has(member.id)) return;

  creating.add(member.id);
  try {
    const existing = store.getByOwner(member.id);
    if (existing) {
      const channel = await client.channels.fetch(existing.channelId).catch(() => null);
      if (channel?.isVoiceBased()) {
        await member.voice.setChannel(channel, 'Личный голосовой канал');
        return;
      }
      await store.remove(existing.channelId);
    }

    const guild = state.guild;
    const hub = await guild.channels.fetch(state.channelId).catch(() => null);
    const categoryId = config.voiceCategoryId ?? hub?.parentId ?? null;
    const name = formatVoiceName(config.voiceNameTemplate, member);

    const channel = await guild.channels.create({
      name,
      type: ChannelType.GuildVoice,
      parent: categoryId || undefined,
      userLimit: config.voiceUserLimit || undefined,
      permissionOverwrites: tempChannelOverwrites({
        guildId: guild.id,
        ownerId: member.id,
        botId: guild.members.me?.id ?? guild.client.user.id,
        memberRoleId: config.memberRoleId,
        guestRoleId: config.guestRoleId,
      }),
      reason: `Личный голосовой канал для ${member.user.tag}`,
    });

    await store.add(channel.id, member.id);
    try {
      await member.voice.setChannel(channel, 'Личный голосовой канал');
    } catch (error) {
      logger.warn({ err: error, channelId: channel.id }, 'Не удалось переместить в личный канал');
    }
    logger.info({ channelId: channel.id, ownerId: member.id }, 'Создан личный голосовой канал');
  } catch (error) {
    logger.error({ err: error, userId: member.id }, 'Не удалось создать голосовой канал');
  } finally {
    creating.delete(member.id);
  }
}

async function syncGuestVoiceAccess(client, config, store, logger, oldState, newState) {
  if (!config.guestRoleId) return;
  const member = newState.member ?? oldState.member;
  if (!member || member.user.bot) return;

  const oldEntry = oldState.channelId
    ? store.list().find((item) => item.channelId === oldState.channelId)
    : null;
  const newEntry = newState.channelId
    ? store.list().find((item) => item.channelId === newState.channelId)
    : null;

  if (oldEntry && oldState.channelId !== newState.channelId) {
    const oldChannel = await client.channels.fetch(oldState.channelId).catch(() => null);
    await oldChannel?.permissionOverwrites
      .delete(member.id)
      .catch((error) => logger.warn({ err: error }, 'Не удалось убрать доступ гостя к комнате'));
  }

  if (newEntry && member.roles.cache.has(config.guestRoleId)) {
    const channel = await client.channels.fetch(newState.channelId).catch(() => null);
    await channel?.permissionOverwrites
      .edit(member.id, {
        ViewChannel: true,
        Connect: true,
      })
      .catch((error) => logger.warn({ err: error }, 'Не удалось выдать гостю доступ к комнате'));
  }
}

export async function handleVoiceStateUpdate(oldState, newState, ctx) {
  const { client, config, voiceStore, logger } = ctx;
  if (!voiceStore) return;
  const member = newState.member ?? oldState.member;
  if (!member || member.user.bot) return;

  if (oldState.channelId && oldState.channelId !== newState.channelId) {
    const found = await findTempChannel(client, voiceStore, oldState.channelId);
    if (found && found.entry.ownerId === member.id) {
      await transferOrDeleteTempChannel(
        client,
        config,
        voiceStore,
        logger,
        found.entry,
        found.channel,
        member.id,
      );
    }
  }

  if (
    config.voiceHubChannelIds.includes(newState.channelId) &&
    oldState.channelId !== newState.channelId
  ) {
    await createTempChannel(client, config, voiceStore, logger, newState);
  }

  await syncGuestVoiceAccess(client, config, voiceStore, logger, oldState, newState);
}

export async function handleVoiceChannelDelete(channel, ctx) {
  if (!ctx.voiceStore) return;
  await ctx.voiceStore.remove(channel.id);
}

export async function handleVoiceMemberRemove(member, ctx) {
  const { client, config, voiceStore, logger } = ctx;
  if (!voiceStore) return;

  const owned = voiceStore.list().filter((item) => item.ownerId === member.id);
  for (const entry of owned) {
    const channel = await client.channels.fetch(entry.channelId).catch(() => null);
    if (!channel) {
      await voiceStore.remove(entry.channelId);
      continue;
    }
    await transferOrDeleteTempChannel(
      client,
      config,
      voiceStore,
      logger,
      entry,
      channel,
      member.id,
    );
  }
}

export async function recoverVoiceChannels(client, config, store, logger) {
  for (const entry of store.list()) {
    const channel = await client.channels.fetch(entry.channelId).catch(() => null);
    if (!channel) {
      await store.remove(entry.channelId);
      continue;
    }

    if (!channel.members?.has(entry.ownerId)) {
      const hasOthers = channel.members?.some((member) => !member.user.bot) ?? false;
      if (hasOthers) {
        await transferOrDeleteTempChannel(
          client,
          config,
          store,
          logger,
          entry,
          channel,
          entry.ownerId,
        );
        continue;
      }
      await channel
        .delete('Владелец больше не находится в канале')
        .catch((error) => logger.warn({ err: error, channelId: entry.channelId }, 'Ошибка очистки канала'));
      await store.remove(entry.channelId);
      continue;
    }

    try {
      const guild = await client.guilds.fetch(config.guildId);
      await applyTempChannelOverwrites(guild, channel, config, entry.ownerId);
      if (config.guestRoleId) {
        for (const member of channel.members.values()) {
          if (member.roles.cache.has(config.guestRoleId)) {
            await channel.permissionOverwrites.edit(member.id, {
              ViewChannel: true,
              Connect: true,
            });
          }
        }
      }
    } catch (error) {
      logger.warn({ err: error, channelId: entry.channelId }, 'Не удалось обновить доступ к комнате');
    }

    logger.info({ channelId: entry.channelId, ownerId: entry.ownerId }, 'Голосовой канал восстановлен');
  }
}

export function startVoiceCleanupScheduler(client, config, store, logger, intervalMs = 5 * 60 * 1000) {
  if (!store) return null;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void recoverVoiceChannels(client, config, store, logger)
      .catch((error) => logger.warn({ err: error }, 'Ошибка очистки голосовых каналов'))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref?.();
  return timer;
}
