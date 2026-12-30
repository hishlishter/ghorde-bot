import { moscowClock } from './rchd-honor.js';
import { rosterUserIds } from './rchd-roster-ui.js';

const REMINDER_MINUTES = 20 * 60 + 30;

export function rchdReminderActionFor(now = new Date()) {
  const clock = moscowClock(now);
  if (clock.day === 3 && clock.minutes >= REMINDER_MINUTES) {
    return { dateKey: clock.dateKey };
  }
  return null;
}

export async function runRchdReminder(
  client,
  config,
  rchdStore,
  rosterStore,
  logger,
  now = new Date(),
) {
  if (!rchdStore || !rosterStore) return;
  const action = rchdReminderActionFor(now);
  if (!action) return;

  const meta = rchdStore.getRosterResetMeta();
  if (meta.lastRosterReminderDate === action.dateKey) return;

  const rosters = rosterStore.getAll();
  const raidTypes = [];
  const ids = new Set();
  if (rosters.attack) {
    raidTypes.push('АТАКА');
    for (const id of rosterUserIds(rosters.attack)) ids.add(id);
  }
  if (rosters.defense) {
    raidTypes.push('ЗАЩИТА');
    for (const id of rosterUserIds(rosters.defense)) ids.add(id);
  }
  if (ids.size === 0) {
    await rchdStore.markRosterReminder(action.dateKey);
    return;
  }

  const opponent = [
    rosters.attack?.opponent,
    rosters.defense?.opponent,
  ].filter(Boolean).join(' / ');

  for (const userId of ids) {
    try {
      const user = await client.users.fetch(userId);
      await user.send({
        content: [
          '⚔️ Напоминание: сегодня РЧД.',
          `Сбор в 20:30. Состав: **${raidTypes.join(' / ')}**.`,
          opponent ? `Соперник: **${opponent}**.` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      logger.warn({ err: error, userId }, 'Не удалось отправить напоминание о РЧД');
    }
  }

  await rchdStore.markRosterReminder(action.dateKey);
  logger.info({ dateKey: action.dateKey, count: ids.size }, 'Отправлены напоминания о РЧД');
}

export function startRchdReminderScheduler(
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
      await runRchdReminder(client, config, rchdStore, rosterStore, logger);
    } catch (error) {
      logger.error({ err: error }, 'Ошибка напоминаний о РЧД');
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(tick, 30_000);
  timer.unref?.();
  logger.info({}, 'Планировщик напоминаний о РЧД запущен');
  return timer;
}
