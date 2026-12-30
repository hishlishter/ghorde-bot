export const RCHD_ASPECTS = [
  { key: 'attack', label: 'Нападение', name: 'AA', id: '1587420151614148618' },
  { key: 'defense', label: 'Защита', name: 'AZ', id: '1587420209466310676' },
  { key: 'healing', label: 'Исцеление', name: 'AI', id: '1587420176431976518' },
  { key: 'support', label: 'Поддержка', name: 'AP', id: '1587420194148450455' },
  { key: 'suppression', label: 'Подавление', name: 'AH', id: '1587420225660395641' },
];

const ASPECTS_BY_KEY = new Map(RCHD_ASPECTS.map((item) => [item.key, item]));

export function isRchdAspect(key) {
  return ASPECTS_BY_KEY.has(key);
}

export function aspectEmoji(key) {
  const aspect = ASPECTS_BY_KEY.get(key);
  return aspect ? `<:${aspect.name}:${aspect.id}>` : '';
}

export function aspectEmojiOption(key) {
  const aspect = ASPECTS_BY_KEY.get(key);
  return aspect ? { id: aspect.id, name: aspect.name } : undefined;
}

export function aspectLabel(key) {
  return ASPECTS_BY_KEY.get(key)?.label ?? null;
}

export function aspectText(key, fallback = '') {
  const aspect = ASPECTS_BY_KEY.get(key);
  return aspect ? `${aspectEmoji(key)} ${aspect.label}` : fallback;
}
