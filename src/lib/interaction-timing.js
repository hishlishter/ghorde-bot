/**
 * Замеры времени обработки interaction'ов (нажатия кнопок, выбор в меню, модалки, команды).
 * Используются только для диагностики: в лог пишется тип, имя (customId/команда),
 * пользователь и длительность обработки в миллисекундах.
 */
export const SLOW_INTERACTION_MS = 1000;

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
