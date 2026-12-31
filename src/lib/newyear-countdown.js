/**
 * Новогодний обратный отсчёт в V2-сообщении канала «🎄｜2027-🎉».
 *
 * Пока до Нового года (00:00 МСК 1 января 2027) остаётся время, бот раз в 5 секунд
 * пересчитывает остаток и редактирует первый текстовый блок сообщения:
 * «До Нового года осталось: 20 ч 58 мин 30 сек».
 * В момент полуночи сообщение один раз заменяется на поздравление, после чего
 * таймер останавливается.
 *
 * ID канала и сообщения захардкожены: это разовая сезонная функция для гильдии.
 */
import { Routes } from 'discord.js';

export const COUNTDOWN_CHANNEL_ID = '1587987052530508007';
export const COUNTDOWN_MESSAGE_ID = '1587988000355393809';
export const NEW_YEAR_AT = Date.parse('2027-01-01T00:00:00+03:00');
export const NEW_YEAR_EPOCH = Math.floor(NEW_YEAR_AT / 1000);
export const UPDATE_INTERVAL_MS = 5000;
export const COUNTDOWN_TOKEN = '{{countdown}}';
export const ERROR_LOG_THROTTLE_MS = 60_000;

export const GREETING = [
  '## 🎉 С Новым годом, «Золотая Орда»! 🎉',
  '',
  '<:zo_fireworks:1587780027469271060> <:zo_tree:1587780010561900544> <:zo_gift:1587780015469363224> <:zo_2027:1587780022737830050> <:zo_fireworks:1587780027469271060>',
  '',
  'Пусть 2027 год принесёт победы в боях, надёжных соратников и много тёплых вечеров в кругу гильдии.',
  '',
  '🎅 Ждите отдельное новогоднее поздравление от **Лидера «Золотой Орды»**!',
  '',
  '<:zo_mandarin:1587780017662726276> <:zo_olivier:1587780020510785647> <:zo_santa_hat:1587780024709283983> <:christmas_pepe_yes:1587780029377683509>',
  '',
  '-# Золотая Орда • Нить Судьбы',
].join('\n');

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Человекочитаемый остаток: «2 ч 05 мин 09 сек», «5 мин 09 сек», «9 сек».
 * @param {number} remainingMs
 * @returns {string}
 */
export function formatRemaining(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '0 сек';
  const total = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours} ч ${pad2(minutes)} мин ${pad2(seconds)} сек`;
  if (minutes > 0) return `${minutes} мин ${pad2(seconds)} сек`;
  return `${seconds} сек`;
}

const COUNTDOWN_LABEL = '**До Нового года осталось:**';
const COUNTDOWN_LINE_RE = /(\*\*До Нового года осталось:\*\*[ \t]*)([^\n]*)/;

/**
 * Заменяет Discord-метку `<t:epoch:R>` (или уже отформатированный числовой остаток
 * после той же подписи) на внутренний токен, чтобы можно было пересчитывать
 * текст на каждом тике, не теряя шаблон. Так перезапуск бота посреди отсчёта
 * не ломает таймер.
 * @param {string} text
 * @param {number} [epoch]
 */
export function prepareCountdownTemplate(text, epoch = NEW_YEAR_EPOCH) {
  const raw = typeof text === 'string' ? text : '';
  const discordTag = `<t:${epoch}:R>`;
  if (raw.includes(discordTag)) return { ok: true, template: raw.split(discordTag).join(COUNTDOWN_TOKEN) };
  if (raw.includes(COUNTDOWN_LABEL) && COUNTDOWN_LINE_RE.test(raw)) {
    return {
      ok: true,
      template: raw.replace(COUNTDOWN_LINE_RE, (_m, label) => `${label}${COUNTDOWN_TOKEN}`),
    };
  }
  return { ok: false, template: raw };
}

/**
 * Подставляет текущий остаток в шаблон.
 * @param {string} template
 * @param {number} remainingMs
 */
export function renderCountdown(template, remainingMs) {
  return String(template ?? '').split(COUNTDOWN_TOKEN).join(formatRemaining(remainingMs));
}

/**
 * Первый текстовый блок (type 10) в дереве компонентов (поиск в глубину).
 * @param {any[]} components
 * @returns {string | null}
 */
export function findFirstTextContent(components) {
  for (const c of components || []) {
    if (!c || typeof c !== 'object') continue;
    if (c.type === 10) return typeof c.content === 'string' ? c.content : '';
    if (Array.isArray(c.components)) {
      const nested = findFirstTextContent(c.components);
      if (nested !== null) return nested;
    }
    if (c.accessory) {
      const nested = findFirstTextContent([c.accessory]);
      if (nested !== null) return nested;
    }
  }
  return null;
}

function cleanComponent(c, state) {
  if (!c || typeof c !== 'object') return c;
  if (c.type === 10) {
    if (!state.used) {
      state.used = true;
      return { type: 10, content: state.content };
    }
    return { type: 10, content: c.content };
  }
  if (c.type === 12) {
    return {
      type: 12,
      items: (c.items || []).map((i) => ({
        media: { url: i.media.url },
        ...(i.description ? { description: i.description } : {}),
        ...(i.spoiler ? { spoiler: true } : {}),
      })),
    };
  }
  if (c.type === 14) {
    return { type: 14, divider: !!c.divider, spacing: c.spacing ?? 1 };
  }
  if (c.type === 17) {
    const out = {
      type: 17,
      components: (c.components || []).map((x) => cleanComponent(x, state)),
    };
    if (c.accent_color !== null && c.accent_color !== undefined) out.accent_color = c.accent_color;
    if (c.spoiler) out.spoiler = true;
    return out;
  }
  if (c.type === 1) {
    return {
      type: 1,
      components: (c.components || []).map((b) => ({
        type: 2,
        style: b.style,
        label: b.label,
        ...(b.emoji ? { emoji: b.emoji } : {}),
        ...(b.url ? { url: b.url } : {}),
        ...(b.custom_id ? { custom_id: b.custom_id } : {}),
        ...(b.disabled ? { disabled: true } : {}),
      })),
    };
  }
  if (c.type === 9) {
    return {
      type: 9,
      ...(c.accessory ? { accessory: cleanComponent(c.accessory, state) } : {}),
      components: (c.components || []).map((x) => cleanComponent(x, state)),
    };
  }
  return c;
}

/**
 * Собирает payload компонентов для PATCH: проставляет новый текст первому
 * текстовому блоку, остальные блоки (медиа, разделители, кнопки) сохраняет.
 * @param {any[]} components компоненты из GET сообщения
 * @param {string} firstTextContent
 */
export function buildEditedComponents(components, firstTextContent) {
  const state = { used: false, content: firstTextContent };
  const out = (components || []).map((c) => cleanComponent(c, state));
  return { components: out, replaced: state.used };
}

/**
 * Запускает цикл обновления обратного отсчёта.
 * @param {import('discord.js').Client} client
 * @param {{ info: Function, warn: Function }} logger
 * @param {{ channelId?: string, messageId?: string, intervalMs?: number, now?: () => number, newYearAt?: number }} [options]
 */
export function startNewYearCountdown(client, logger, options = {}) {
  const channelId = options.channelId ?? COUNTDOWN_CHANNEL_ID;
  const messageId = options.messageId ?? COUNTDOWN_MESSAGE_ID;
  const intervalMs = options.intervalMs ?? UPDATE_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());
  const newYearAt = options.newYearAt ?? NEW_YEAR_AT;

  let stopped = false;
  let finished = false;
  let timer = null;
  let template = null;
  let rawComponents = null;
  let firstEditLogged = false;
  let lastErrorLogAt = 0;

  async function patchFirstText(content) {
    const built = buildEditedComponents(rawComponents, content);
    if (!built.replaced) throw new Error('В сообщении не найден текстовый блок');
    await client.rest.patch(Routes.channelMessage(channelId, messageId), {
      body: { flags: 32768, components: built.components },
    });
  }

  async function tick() {
    try {
      if (template === null) {
        const message = await client.rest.get(Routes.channelMessage(channelId, messageId));
        const firstText = findFirstTextContent(message.components || []);
        const prepared = prepareCountdownTemplate(firstText ?? '');
        if (!prepared.ok) {
          finished = true;
          logger.info({ messageId }, 'Обратный отсчёт: в сообщении нет таймера, обновление не требуется');
          return;
        }
        rawComponents = message.components || [];
        template = prepared.template;
      }

      const remaining = newYearAt - now();
      if (remaining <= 0) {
        await patchFirstText(GREETING);
        finished = true;
        logger.info({ messageId }, 'Новогодний обратный отсчёт заменён поздравлением');
        return;
      }

      await patchFirstText(renderCountdown(template, remaining));
      if (!firstEditLogged) {
        firstEditLogged = true;
        logger.info({ messageId, intervalMs }, 'Новогодний обратный отсчёт запущен');
      }
    } catch (error) {
      const current = now();
      if (current - lastErrorLogAt >= ERROR_LOG_THROTTLE_MS) {
        lastErrorLogAt = current;
        logger.warn({ err: error, messageId }, 'Не удалось обновить новогодний обратный отсчёт');
      }
    }
  }

  async function loop() {
    if (stopped || finished) return;
    await tick();
    if (stopped || finished) return;
    timer = setTimeout(loop, intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  timer = setTimeout(loop, 0);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
