import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VoiceStore } from '../src/lib/voice-store.js';
import { formatVoiceName, tempChannelOverwrites } from '../src/handlers/voice.js';
import { PermissionFlagsBits } from 'discord.js';

test('voice: имя канала подставляет ник и обрезается', () => {
  assert.equal(formatVoiceName('🔊 {name}', { displayName: 'Игрок' }), '🔊 Игрок');
  assert.equal(
    formatVoiceName('{name}', { displayName: 'Очень длинный ник' }).length <= 100,
    true,
  );
  assert.equal(formatVoiceName('{name}', { displayName: '' }), '🔊 Личный канал');
});

test('voice: гости видят гостевую комнату, участники могут перетаскивать', () => {
  const overwrites = tempChannelOverwrites({
    guildId: '1',
    ownerId: '2',
    botId: '3',
    memberRoleId: '4',
    guestRoleId: '5',
  });

  const everyone = overwrites.find((item) => item.id === '1');
  assert.ok(everyone.deny.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(everyone.deny.includes(PermissionFlagsBits.Connect));

  const members = overwrites.find((item) => item.id === '4');
  assert.ok(members.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(members.allow.includes(PermissionFlagsBits.MoveMembers));

  const guests = overwrites.find((item) => item.id === '5');
  assert.ok(guests.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(guests.allow.includes(PermissionFlagsBits.Connect));
});

test('voice store: хранит владельца и удаляет канал', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-voice-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await VoiceStore.open(path.join(directory, 'voice.json'));

  await store.add('111111111111111111', '222222222222222222');
  assert.equal(store.getByOwner('222222222222222222').channelId, '111111111111111111');

  await store.updateOwner('111111111111111111', '333333333333333333');
  assert.equal(store.getByOwner('333333333333333333').channelId, '111111111111111111');
  assert.equal(store.getByOwner('222222222222222222'), null);

  await store.remove('111111111111111111');
  assert.equal(store.getByOwner('333333333333333333'), null);
});
