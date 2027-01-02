import { createMemberNameResolver } from './stats-report.js';

const inFlight = new WeakMap();
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Обновляет кэш участников сервера. Если обновление уже идёт, возвращает
 * тот же промис, чтобы не запускать параллельные запросы списка участников.
 */
export function refreshMemberCache(client, config, logger) {
  const existing = inFlight.get(client);
  if (existing) return existing;

  const run = Promise.resolve()
    .then(async () => {
      const guild = await Promise.resolve(
        client.guilds.cache?.get(config.guildId) ?? client.guilds.fetch(config.guildId),
      );
      await guild.members.fetch({ force: true });
    })
    .catch((error) => {
      logger?.warn?.({ err: error }, 'Не удалось обновить список участников сервера');
    })
    .finally(() => {
      if (inFlight.get(client) === run) inFlight.delete(client);
    });
  inFlight.set(client, run);
  return run;
}

/**
 * Возвращает сервер с заполненным кэшем участников. Если кэш пуст
 * (например, сразу после запуска), дожидается одного обновления.
 */
export async function getGuildWithMemberCache(client, config, logger) {
  const guild = await Promise.resolve(
    client.guilds.cache?.get(config.guildId) ?? client.guilds.fetch(config.guildId),
  );
  if (guild.members.cache.size === 0) {
    await refreshMemberCache(client, config, logger);
  }
  return guild;
}

/**
 * Резолвер имён участников для отчётов. Строится по локальному кэшу
 * и не запрашивает весь список участников на каждое нажатие кнопки.
 */
export async function resolveMemberNameResolver(client, config, logger) {
  try {
    const guild = await getGuildWithMemberCache(client, config, logger);
    return createMemberNameResolver(guild);
  } catch {
    return (name) => name;
  }
}

export function startMemberCacheScheduler(client, config, logger) {
  const tick = () => {
    void refreshMemberCache(client, config, logger);
  };
  // Заполняем кэш сразу после запуска, не дожидаясь первых пяти минут.
  tick();
  const timer = setInterval(tick, REFRESH_INTERVAL_MS);
  timer.unref?.();
  logger.info({}, 'Планировщик обновления участников запущен');
  return timer;
}
