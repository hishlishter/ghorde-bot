import { OverwriteType, PermissionFlagsBits } from 'discord.js';

export function applicationPermissionOverwrites({ applicantId, guestRoleId }) {
  const overwrites = [
    {
      id: applicantId,
      type: OverwriteType.Member,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    },
  ];

  if (guestRoleId) {
    overwrites.push({
      id: guestRoleId,
      type: OverwriteType.Role,
      deny: [
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.SendMessagesInThreads,
      ],
    });
  }

  return overwrites;
}

export async function applyApplicationPermissions(channel, options) {
  await Promise.all(
    applicationPermissionOverwrites(options).map(async (overwrite) => {
      const permissions = {
        ...Object.fromEntries(
          (overwrite.allow ?? []).map((flag) => [flagName(flag), true]),
        ),
        ...Object.fromEntries(
          (overwrite.deny ?? []).map((flag) => [flagName(flag), false]),
        ),
      };
      // Явно указываем тип: иначе discord.js пытается найти пользователя/роль в кэше
      // и падает, если заявителя или роли там нет.
      await channel.permissionOverwrites.edit(overwrite.id, permissions, {
        type: overwrite.type,
      });
    }),
  );
}

export async function removeApplicationPermissions(client, application, logger) {
  try {
    const channel =
      client.channels.cache?.get(application.channelId) ??
      (await client.channels.fetch(application.channelId));
    await channel.permissionOverwrites.delete(application.applicantId);
  } catch (error) {
    logger.warn(
      { err: error, applicationId: application.id },
      'Не удалось снять персональный доступ к форуму заявок',
    );
  }
}

function flagName(flag) {
  if (flag === PermissionFlagsBits.ViewChannel) return 'ViewChannel';
  if (flag === PermissionFlagsBits.SendMessages) return 'SendMessages';
  if (flag === PermissionFlagsBits.SendMessagesInThreads) return 'SendMessagesInThreads';
  if (flag === PermissionFlagsBits.ReadMessageHistory) return 'ReadMessageHistory';
  if (flag === PermissionFlagsBits.AttachFiles) return 'AttachFiles';
  return 'ViewChannel';
}

export async function ensureOpenApplicationPermissions(
  client,
  store,
  config,
  logger,
) {
  for (const application of store.listOpenApplications()) {
    try {
      const channel = await client.channels.fetch(application.channelId);
      await applyApplicationPermissions(channel, {
        applicantId: application.applicantId,
        guestRoleId: config.guestRoleId,
      });
    } catch (error) {
      logger.warn(
        { err: error, applicationId: application.id },
        'Не удалось применить права к форуму заявки',
      );
    }
  }
}
