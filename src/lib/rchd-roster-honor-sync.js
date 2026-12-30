import { rosterUserIds } from './rchd-roster-ui.js';

export async function syncRchdRosterHonorRoles(
  client,
  config,
  rchdStore,
  rosterStore,
  logger,
) {
  if (!rchdStore || !rosterStore || !config.rchdHonorRoleId) return;

  try {
    const guild = await client.guilds.fetch(config.guildId);
    const role = await guild.roles.fetch(config.rchdHonorRoleId);
    if (!role) throw new Error('Роль РЧестьД не найдена');

    const rosters = rosterStore.getAll();
    const rosterIds = new Set([
      ...(rosters.attack ? rosterUserIds(rosters.attack) : []),
      ...(rosters.defense ? rosterUserIds(rosters.defense) : []),
    ]);
    const honorApplications = rchdStore
      .listActiveApplications()
      .filter((application) => application.decision === 'honor');

    for (const application of honorApplications) {
      const member = await guild.members.fetch(application.userId).catch(() => null);
      if (!member) continue;
      const inRoster = rosterIds.has(application.userId);
      const hasRole = member.roles.cache.has(role.id);

      if (inRoster && !hasRole) {
        await member.roles
          .add(role, 'РЧД: за честью, включён в список')
          .catch((error) =>
            logger.warn({ err: error, userId: member.id }, 'Не удалось выдать роль РЧестьД'),
          );
      } else if (!inRoster && hasRole) {
        await member.roles
          .remove(role, 'РЧД: не включён в список')
          .catch((error) =>
            logger.warn({ err: error, userId: member.id }, 'Не удалось снять роль РЧестьД'),
          );
      }
    }
  } catch (error) {
    logger.warn({ err: error }, 'Не удалось синхронизировать роли РЧестьД со списками');
  }
}
