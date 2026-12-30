import { PermissionFlagsBits } from 'discord.js';
import { refreshMemberCache } from './member-cache.js';

export const GUEST_ROLE_REASON = 'Гостевая роль при входе на сервер';
export const DEFAULT_GUEST_ROLE_RETRY_DELAYS_MS = [2000, 5000];
const RECENT_MEMBER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
// Ошибки, которые не пройдут и при повторе: нет прав, нет роли/участника.
const PERMANENT_ROLE_ERROR_CODES = new Set([10007, 10011, 50001, 50013]);

// В discord.js в roles.cache входит и роль @everyone (её id равен id сервера).
// Она есть у всех, поэтому «без ролей» — это когда других ролей в кэше нет.
function hasAssignedRole(member, guildId) {
  for (const roleId of member.roles.cache.keys()) {
    if (roleId !== guildId) return true;
  }
  return false;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isPermanentRoleError(error) {
  return PERMANENT_ROLE_ERROR_CODES.has(Number(error?.code));
}

function retryDelays(value) {
  if (value === undefined) return DEFAULT_GUEST_ROLE_RETRY_DELAYS_MS;
  return Array.isArray(value) ? value : [];
}

/**
 * Повторяет операцию при сетевых ошибках и таймаутах Discord.
 * Возвращает номер попытки, с которой всё получилось.
 */
async function retryTransient(
  operation,
  { logger, meta = {}, warnMessage, retryDelaysMs, sleep = defaultSleep } = {},
) {
  const delays = retryDelays(retryDelaysMs);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return { result: await operation(), attempts: attempt };
    } catch (error) {
      const canRetry = attempt <= delays.length && !isPermanentRoleError(error);
      if (!canRetry) throw error;
      const delayMs = delays[attempt - 1];
      logger?.warn?.({ err: error, ...meta, attempt, delayMs }, warnMessage);
      await sleep(delayMs);
    }
  }
}

/**
 * Выдаёт роль, повторяя попытку при сетевых ошибках и таймаутах Discord.
 * Возвращает номер попытки, с которой всё получилось.
 */
export async function addRoleWithRetry(member, role, reason, options = {}) {
  const { attempts } = await retryTransient(
    () => member.roles.add(role, reason),
    {
      ...options,
      meta: { userId: member.id },
      warnMessage: 'Не удалось выдать роль, повторяем попытку',
    },
  );
  return attempts;
}

async function resolveGuestRoleForGuild(guild, config, logger, options = {}) {
  const { result: role } = await retryTransient(
    () => guild.roles.fetch(config.guestRoleId),
    {
      ...options,
      logger,
      meta: { roleId: config.guestRoleId },
      warnMessage: 'Не удалось получить гостевую роль, повторяем попытку',
    },
  );
  if (!role) {
    logger?.warn?.({}, 'Гостевая роль не найдена');
    return null;
  }
  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    logger?.warn?.({}, 'Нет права Manage Roles для выдачи гостевой роли');
    return null;
  }
  if (me.roles.highest.comparePositionTo(role) <= 0) {
    logger?.warn?.({}, 'Роль бота должна быть выше гостевой роли');
    return null;
  }
  return role;
}

/**
 * Выдаёт гостевую роль новому участнику. При обрыве связи с Discord
 * делает несколько повторных попыток, чтобы один сбой не оставил
 * новичка без роли.
 */
export async function grantGuestRoleOnJoin(member, config, logger, options = {}) {
  if (!config.guestRoleId) return { status: 'disabled' };
  if (member.user?.bot) return { status: 'bot' };
  if (config.memberRoleId && member.roles.cache.has(config.memberRoleId)) {
    return { status: 'member' };
  }

  try {
    const role = await resolveGuestRoleForGuild(member.guild, config, logger, options);
    if (!role) return { status: 'not-configured' };
    if (member.roles.cache.has(role.id)) return { status: 'already-has-role' };

    const attempts = await addRoleWithRetry(member, role, GUEST_ROLE_REASON, {
      logger,
      retryDelaysMs: options.retryDelaysMs,
      sleep: options.sleep,
    });
    logger?.info?.({ userId: member.id, attempts }, 'Выдана гостевая роль');
    return { status: 'assigned', attempts };
  } catch (error) {
    logger?.error?.({ err: error, userId: member.id }, 'Не удалось выдать гостевую роль');
    return { status: 'failed', error };
  }
}

/**
 * Страховка при запуске: если новичок вошёл, пока связь с Discord оборвалась,
 * и остался вообще без ролей — выдаём гостевую роль задним числом.
 * Трогаем только участников без каких-либо ролей за последние 7 дней.
 */
export async function reconcileRecentGuestRoles(client, config, logger, options = {}) {
  const {
    now = Date.now(),
    maxAgeMs = RECENT_MEMBER_WINDOW_MS,
    retryDelaysMs,
    sleep,
  } = options;
  const result = { checked: 0, granted: 0, failed: 0 };
  if (!config.guestRoleId) return result;

  try {
    const guild = await client.guilds.fetch(config.guildId);
    const role = await resolveGuestRoleForGuild(guild, config, logger, {
      retryDelaysMs,
      sleep,
    });
    if (!role) return result;

    await refreshMemberCache(client, config, logger);
    for (const member of guild.members.cache.values()) {
      if (member.user?.bot || member.id === guild.ownerId) continue;
      const joinedAt = member.joinedTimestamp;
      if (!Number.isFinite(joinedAt) || now - joinedAt > maxAgeMs) continue;
      if (member.roles.cache.has(config.guestRoleId)) continue;
      if (config.memberRoleId && member.roles.cache.has(config.memberRoleId)) continue;
      // Только участники вообще без ролей (кроме @everyone): так мы не заденем тех,
      // кому роли уже выданы вручную или другим ботом.
      if (hasAssignedRole(member, guild.id)) continue;

      result.checked += 1;
      try {
        const attempts = await addRoleWithRetry(
          member,
          role,
          `${GUEST_ROLE_REASON} (догрузка при запуске)`,
          { logger, retryDelaysMs, sleep },
        );
        result.granted += 1;
        logger?.info?.({ userId: member.id, attempts }, 'Гостевая роль догружена при запуске');
      } catch (error) {
        result.failed += 1;
        logger?.error?.({ err: error, userId: member.id }, 'Не удалось догрузить гостевую роль');
      }
    }
  } catch (error) {
    logger?.warn?.({ err: error }, 'Не удалось проверить недавних участников без гостевой роли');
  }
  return result;
}
