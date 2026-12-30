import { moscowClock } from './rchd-honor.js';

const CLEANUP_MINUTES = 23 * 60 + 5;

export function rchdRosterCleanupActionFor(now = new Date()) {
  const clock = moscowClock(now);
  if (clock.day === 3 && clock.minutes >= CLEANUP_MINUTES) {
    return { dateKey: clock.dateKey };
  }
  return null;
}

export async function runRchdRosterCleanup(
  client,
  config,
  rchdStore,
  rosterStore,
  logger,
  now = new Date(),
) {
  if (!rchdStore) return;
  const action = rchdRosterCleanupActionFor(now);
  if (!action) return;

  const meta = rchdStore.getRosterResetMeta();
  if (meta.lastRosterRoleCleanupDate === action.dateKey) return;

  const guild = await client.guilds.fetch(config.guildId);
  const role = await guild.roles.fetch(config.rchdHonorRoleId).catch(() => null);
  if (!role) throw new Error('Роль РЧестьД не найдена');

  await guild.members.fetch();
  const holders = [...guild.members.cache.values()].filter(
    (member) => !member.user.bot && member.roles.cache.has(role.id),
  );
  let removed = 0;

  for (const member of holders) {
    try {
      await member.roles.remove(role, 'Снятие роли РЧестьД после отчёта');
      removed += 1;
    } catch (error) {
      logger.warn({ err: error, userId: member.id }, 'Не удалось снять роль РЧестьД');
    }
  }

  await rchdStore.markRosterRoleCleanup(action.dateKey);
  logger.info({ dateKey: action.dateKey, removed }, 'Роль РЧестьД снята после отчёта');
}

export function startRchdRosterCleanupScheduler(
  client,
  config,
  rchdStore,
  rosterStore,
  logger,
) {
  if (!rchdStore) return null;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runRchdRosterCleanup(
        client,
        config,
        rchdStore,
        rosterStore,
        logger,
      );
    } catch (error) {
      logger.error({ err: error }, 'Ошибка снятия роли РЧестьД');
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(tick, 30_000);
  timer.unref?.();
  logger.info({}, 'Планировщик снятия роли РЧестьД запущен');
  return timer;
}
