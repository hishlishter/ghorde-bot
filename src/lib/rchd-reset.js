import { moscowClock } from './rchd-honor.js';
import { rosterUserIds } from './rchd-roster-ui.js';

const RESET_HOUR_MINUTES = 23 * 60;

export function rchdResetActionFor(now = new Date()) {
  const clock = moscowClock(now);
  if (clock.day === 3 && clock.minutes >= RESET_HOUR_MINUTES) {
    return { dateKey: clock.dateKey };
  }
  return null;
}

export async function runRchdResetTick(
  client,
  config,
  store,
  rosterStore,
  logger,
  now = new Date(),
) {
  if (!store) return;
  const action = rchdResetActionFor(now);
  if (!action) return;

  const meta = store.getRosterResetMeta();
  if (meta.lastRosterResetDate === action.dateKey) return;

  const rosters = rosterStore?.getAll() ?? {};
  const rosterIds = new Set([
    ...(rosters.attack ? rosterUserIds(rosters.attack) : []),
    ...(rosters.defense ? rosterUserIds(rosters.defense) : []),
  ]);
  const applications = store.listActiveApplications();

  let honor = [];
  let full = [];
  let roleName = 'РЧестьД';
  try {
    const guild = await client.guilds.fetch(config.guildId);
    const role = await guild.roles.fetch(config.rchdHonorRoleId);
    if (role) roleName = role.name;
    await guild.members.fetch();
    honor = [...guild.members.cache.values()]
      .filter(
        (member) =>
          !member.user.bot &&
          rosterIds.has(member.id) &&
          (!role || member.roles.cache.has(role.id)),
      )
      .map((member) => `<@${member.id}>`);
  } catch (error) {
    logger.warn({ err: error }, 'Не удалось собрать список РЧестьД для отчёта');
  }

  const honorIds = new Set(
    [...honor].map((mention) => mention.replace(/[^\d]/g, '')),
  );
  full = applications
    .filter(
      (item) =>
        item.decision === 'full' &&
        rosterIds.has(item.userId) &&
        !honorIds.has(item.userId),
    )
    .map((item) => `<@${item.userId}>`);

  if (config.rchdHonorChannelId) {
    const channel = await client.channels.fetch(config.rchdHonorChannelId).catch(() => null);
    if (channel?.isTextBased()) {
      const honorText = honor.length > 0 ? honor.join(', ') : 'Список пуст.';
      const fullText = full.length > 0 ? full.join(', ') : 'Список пуст.';
      await channel
        .send({
          content: [
            `⚔️ В списках РЧД участвуют **${honor.length}** игроков с ролью **${roleName}**.`,
            honorText,
            `⚔️ В списках РЧД участвуют **${full.length}** игроков с фулл честью.`,
            fullText,
          ].join('\n'),
          allowedMentions: { parse: [] },
        })
        .catch(() => {});
    }
  }

  await store.resetRosterList(action.dateKey, now);
  logger.info(
    { dateKey: action.dateKey, honor: honor.length, full: full.length },
    'Опубликован отчёт РЧД и сброшен список заявок',
  );
}

export function startRchdResetScheduler(
  client,
  config,
  store,
  rosterStore,
  logger,
) {
  if (!store) return null;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runRchdResetTick(client, config, store, rosterStore, logger);
    } catch (error) {
      logger.error({ err: error }, 'Ошибка сброса заявок РЧД');
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(tick, 30_000);
  timer.unref?.();
  logger.info({}, 'Планировщик сброса заявок РЧД запущен');
  return timer;
}
