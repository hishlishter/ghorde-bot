const CLASS_EMOJIS = {
  bard: { name: 'bard', id: '1581975268195696640' },
  warrior: { name: 'warrior', id: '1581975610002251867' },
  barbarian: { name: 'warrior', id: '1581975610002251867' },
  wizard: { name: 'mage', id: '1581975402870480968' },
  demonologist: { name: 'demon', id: '1581975300042924052' },
  demoni: { name: 'demon', id: '1581975300042924052' },
  priest: { name: 'priest', id: '1581975513310957578' },
  engineer: { name: 'engi', id: '1581975369052065864' },
  mystic: { name: 'psionic', id: '1581975553534206013' },
  necromancer: { name: 'necro', id: '1581975432117489684' },
  scout: { name: 'scout', id: '1581975581719793725' },
  templar: { name: 'paladin', id: '1581975461947383919' },
  paladin: { name: 'paladin', id: '1581975461947383919' },
  pagan: { name: 'druid', id: '1581975335510220870' },
  druid: { name: 'druid', id: '1581975335510220870' },
};

export function classEmoji(key) {
  const emoji = CLASS_EMOJIS[key];
  return emoji ? `<:${emoji.name}:${emoji.id}>` : '';
}

export function classEmojiOption(key) {
  const emoji = CLASS_EMOJIS[key];
  return emoji ? { id: emoji.id, name: emoji.name } : undefined;
}
