const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const HONOR_HOUR_MINUTES = 22 * 60;

/**
 * Возвращает московские день/дату/минуты. Москва — фиксированный UTC+3.
 */
export function moscowClock(now = new Date()) {
  const msk = new Date(now.getTime() + MSK_OFFSET_MS);
  return {
    day: msk.getUTCDay(),
    dateKey: msk.toISOString().slice(0, 10),
    minutes: msk.getUTCHours() * 60 + msk.getUTCMinutes(),
  };
}

/**
 * В четверг с 22:00 — снятие роли. Список по роли в канал не публикуется.
 */
export function honorActionFor(now = new Date()) {
  const clock = moscowClock(now);
  if (clock.day === 4 && clock.minutes >= HONOR_HOUR_MINUTES) {
    return { type: 'cleanup', dateKey: clock.dateKey };
  }
  return null;
}

export async function assignHonorRole(client, config, userId, logger) {
  if (!config.rchdHonorRoleId) return { assigned: false, reason: 'disabled' };

  try {
    const guild = await client.guilds.fetch(config.guildId);
    const [member, role] = await Promise.all([
      guild.members.fetch(userId),
      guild.roles.fetch(config.rchdHonorRoleId),
    ]);
    if (!role) throw new Error('Роль РЧестьД не найдена');
    if (!member.roles.cache.has(role.id)) {
      await member.roles.add(role, 'РЧД: за честью');
    }
    return { assigned: true };
  } catch (error) {
    logger.error({ err: error, userId }, 'Не удалось выдать роль РЧестьД');
    return { assigned: false, reason: 'error' };
  }
}

async function roleMembers(client, config, logger) {
  const guild = await client.guilds.fetch(config.guildId);
  const role = await guild.roles.fetch(config.rchdHonorRoleId);
  if (!role) throw new Error('Роль РЧестьД не найдена');
  await guild.members.fetch();
  return {
    guild,
    role,
    members: [...guild.members.cache.values()]
      .filter((member) => !member.user.bot && member.roles.cache.has(role.id))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'ru')),
  };
}

async function runCleanup(client, config, store, logger, dateKey) {
  const meta = store.getHonorMeta();
  if (meta.lastHonorCleanupDate === dateKey) return;

  const { role, members } = await roleMembers(client, config, logger);
  let removed = 0;
  let failed = 0;

  for (const member of members) {
    try {
      await member.roles.remove(role, 'РЧД: еженедельное снятие роли');
      removed += 1;
    } catch (error) {
      failed += 1;
      logger.warn({ err: error, userId: member.id }, 'Не удалось снять роль РЧестьД');
    }
  }

  await store.markHonorCleanup(dateKey);
  logger.info({ dateKey, removed, failed }, 'Снята роль РЧестьД');
}

export async function runRchdHonorTick(client, config, store, logger, now = new Date()) {
  if (!store || !config.rchdHonorRoleId) return;
  const action = honorActionFor(now);
  if (!action) return;

  await runCleanup(client, config, store, logger, action.dateKey);
}

export function startRchdHonorScheduler(client, config, store, logger) {
  if (!store || !config.rchdHonorRoleId) return null;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runRchdHonorTick(client, config, store, logger);
    } catch (error) {
      logger.error({ err: error }, 'Ошибка планировщика РЧД-честь');
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(tick, 30_000);
  timer.unref?.();
  logger.info({}, 'Планировщик РЧД-честь запущен');
  return timer;
}
