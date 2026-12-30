import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OverwriteType, PermissionFlagsBits } from 'discord.js';
import {
  applicationPermissionOverwrites,
  applyApplicationPermissions,
} from '../src/lib/thread-permissions.js';

test('thread permissions: гость не может писать, заявитель может', () => {
  const overwrites = applicationPermissionOverwrites({
    applicantId: '111111111111111111',
    guestRoleId: '222222222222222222',
  });

  const applicant = overwrites.find((item) => item.id === '111111111111111111');
  assert.equal(applicant.type, OverwriteType.Member);
  assert.ok(applicant.allow.includes(PermissionFlagsBits.SendMessagesInThreads));

  const guest = overwrites.find((item) => item.id === '222222222222222222');
  assert.equal(guest.type, OverwriteType.Role);
  assert.ok(guest.deny.includes(PermissionFlagsBits.SendMessages));
  assert.ok(guest.deny.includes(PermissionFlagsBits.SendMessagesInThreads));
});

test('thread permissions: тип перезаписи передаётся явно, без поиска в кэше', async () => {
  const calls = [];
  const channel = {
    permissionOverwrites: {
      async edit(id, permissions, options) {
        calls.push({ id, permissions, options });
      },
    },
  };

  await applyApplicationPermissions(channel, {
    applicantId: '111111111111111111',
    guestRoleId: '222222222222222222',
  });

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], {
    id: '111111111111111111',
    permissions: {
      ViewChannel: true,
      SendMessages: true,
      SendMessagesInThreads: true,
      ReadMessageHistory: true,
      AttachFiles: true,
    },
    options: { type: OverwriteType.Member },
  });
  assert.deepEqual(calls[1], {
    id: '222222222222222222',
    permissions: {
      SendMessages: false,
      SendMessagesInThreads: false,
    },
    options: { type: OverwriteType.Role },
  });
});
