/**
 * Замеры времени обработки interaction'ов (нажатия кнопок, выбор в меню, модалки, команды).
 * Используются только для диагностики: в лог и в JSONL-файл пишется тип, имя
 * (customId/команда), пользователь и длительность обработки в миллисекундах.
 */
import { appendFile } from 'node:fs/promises';

export const SLOW_INTERACTION_MS = 1000;
export const DEFAULT_TIMING_LOG_FILE = 'data/interaction-timing.log';

/**
 * @param {any} interaction
 * @returns {{ kind: string, name: string }}
 */
export function describeInteraction(interaction) {
  let kind = 'unknown';
  let name = '';
  if (typeof interaction?.isChatInputCommand === 'function' && interaction.isChatInputCommand()) {
    kind = 'command';
    name = interaction.commandName ?? '';
  } else if (typeof interaction?.isButton === 'function' && interaction.isButton()) {
    kind = 'button';
    name = interaction.customId ?? '';
  } else if (typeof interaction?.isAnySelectMenu === 'function' && interaction.isAnySelectMenu()) {
    kind = 'select';
    name = interaction.customId ?? '';
  } else if (typeof interaction?.isModalSubmit === 'function' && interaction.isModalSubmit()) {
    kind = 'modal';
    name = interaction.customId ?? '';
  } else if (typeof interaction?.isAutocomplete === 'function' && interaction.isAutocomplete()) {
    kind = 'autocomplete';
    name = interaction.commandName ?? '';
  }
  return { kind, name: typeof name === 'string' ? name.slice(0, 120) : '' };
}

/**
 * @param {any} interaction
 * @param {number} durationMs
 */
export function interactionTimingMeta(interaction, durationMs) {
  const { kind, name } = describeInteraction(interaction);
  const rounded = Math.max(0, Math.round(Number(durationMs) || 0));
  return {
    kind,
    name,
    userId: interaction?.user?.id ?? null,
    durationMs: rounded,
    slow: rounded >= SLOW_INTERACTION_MS,
  };
}

/**
 * Строка для JSONL-файла замеров.
 * @param {object} meta результат interactionTimingMeta
 * @param {Date} [now]
 */
export function formatTimingLogLine(meta, now = new Date()) {
  return `${JSON.stringify({ ts: now.toISOString(), ...meta })}\n`;
}

/**
 * Дописывает замер в JSONL-файл (по умолчанию data/interaction-timing.log,
 * в контейнере это /app/data — постоянное хранилище). Ошибки записи не должны
 * влиять на обработку interaction'а, поэтому вызывающий код сам их глотает.
 * @param {object} meta
 * @param {string} [file]
 */
export async function appendInteractionTiming(meta, file = DEFAULT_TIMING_LOG_FILE) {
  await appendFile(file, formatTimingLogLine(meta), 'utf8');
}
