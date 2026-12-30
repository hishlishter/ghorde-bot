import { moscowClock } from './rchd-honor.js';
import { ensureRchdRosterPanel } from '../handlers/rchd-roster.js';

const LOCK_MINUTES = 22 * 60;

export function rchdRosterLockActionFor(now = new Date()) {
  const clock = moscowClock(now);
  if (clock.day === 3 && clock.minutes >= LOCK_MINUTES) {
    return { dateKey: clock.dateKey };
  }
  return null;
}

export async function runRchdRosterLock(
  client,
  config,
  rchdStore,
  rosterStore,
  logger,
  now = new Date(),
) {
  if (!rchdStore || !rosterStore) return;
  const action = rchdRosterLockActionFor(now);
  if (!action) return;

  const meta = rchdStore.getRosterResetMeta();
  if (meta.lastRosterLockDate === action.dateKey) return;

  const count = await rosterStore.lockAll(now);
  await rchdStore.markRosterLock(action.dateKey);
  await ensureRchdRosterPanel(client, config, rosterStore, logger).catch(() => {});
  logger.info({ dateKey: action.dateKey, count }, 'Списки РЧД закрыты на изменение');

  const channel = await client.channels.fetch(config.rchdAdminChannelId).catch(() => null);
  if (channel?.isTextBased()) {
    await channel
      .send({
        content: '🔒 Списки РЧД закрыты. Изменения — только в новых списках на следующую неделю.',
        allowedMentions: { parse: [] },
      })
      .catch(() => {});
  }
}

export function startRchdRosterLockScheduler(
  client,
  config,
  rchdStore,
  rosterStore,
  logger,
) {
  if (!rchdStore || !rosterStore) return null;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runRchdRosterLock(client, config, rchdStore, rosterStore, logger);
    } catch (error) {
      logger.error({ err: error }, 'Ошибка закрытия списков РЧД');
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(tick, 30_000);
  timer.unref?.();
  logger.info({}, 'Планировщик закрытия списков РЧД запущен');
  return timer;
}
