import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ChannelType } from 'discord.js';
import { RchdStore } from '../src/lib/rchd-store.js';
import { RchdRosterStore } from '../src/lib/rchd-roster-store.js';
import { handleRchdSignupModal } from '../src/handlers/rchd.js';
import {
  handleRchdRosterAdd,
  handleRchdRosterAspect,
  handleRchdRosterClass,
  handleRchdRosterClassify,
  handleRchdRosterOpen,
  handleRchdRosterOpponent,
  handleRchdRosterOpponentModal,
  handleRchdRosterPublish,
  handleRchdRosterRemove,
  handleRchdRosterUsers,
} from '../src/handlers/rchd-roster.js';

async function setupStores(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'discord-rchd-aspect-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    rchdStore: await RchdStore.open(path.join(directory, 'rchd.json')),
    rchdRosterStore: await RchdRosterStore.open(path.join(directory, 'rosters.json')),
  };
}

function createLogger() {
  const entries = { info: [], warn: [], error: [] };
  return {
    entries,
    info(meta, message) {
      entries.info.push({ meta, message });
    },
    warn(meta, message) {
      entries.warn.push({ meta, message });
    },
    error(meta, message) {
      entries.error.push({ meta, message });
    },
  };
}

function makeInteraction({
  customId = '',
  userId = 'admin-1',
  channelId = 'roster-channel',
  values = [],
  fields = null,
} = {}) {
  const interaction = {
    customId,
    user: { id: userId, username: userId },
    member: { displayName: 'Админ' },
    channelId,
    values,
    fields,
    replies: [],
    updates: [],
    deferredReplies: [],
    deferredUpdates: [],
    edits: [],
    followUps: [],
    modals: [],
    async reply(payload) {
      interaction.replies.push(payload);
    },
    async update(payload) {
      interaction.updates.push(payload);
    },
    async deferReply(payload) {
      interaction.deferredReplies.push(payload);
    },
    async deferUpdate() {
      interaction.deferredUpdates.push(true);
    },
    async editReply(payload) {
      interaction.edits.push(payload);
    },
    async followUp(payload) {
      interaction.followUps.push(payload);
    },
    async showModal(modal) {
      interaction.modals.push(modal);
    },
  };
  return interaction;
}

function payloadComponents(payload) {
  return payload.components.flatMap((row) => row.toJSON().components);
}

function draftIdFrom(payload) {
  const component = payloadComponents(payload).find((item) =>
    item.custom_id?.startsWith('rchd-roster:aspect:'),
  );
  return component.custom_id.slice('rchd-roster:aspect:'.length);
}

function embedFields(embed) {
  return Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
}

async function acceptedApplication(store, userId, overrides = {}) {
  const created = await store.createApplication({
    guildId: 'guild-1',
    channelId: 'admin-channel',
    messageId: `msg-${userId}`,
    userId,
    userName: userId,
    nick: `Игрок ${userId}`,
    honor: 100,
    characterClass: 'bard',
    aspect: 'attack',
    ...overrides,
  });
  const { application } = await store.updateApplication(created.id, (item) => {
    item.status = 'accepted';
    item.decision = 'honor';
    item.decidedAt = new Date().toISOString();
    item.decidedBy = 'admin-1';
    item.decidedByName = 'Админ';
    return { changed: true };
  });
  return application;
}

function buildClient() {
  const dms = [];
  const listMessages = [];
  const rosterPanelMessages = [];
  let listSequence = 0;

  const guild = {
    members: {
      cache: new Map(),
      async fetch(arg) {
        if (arg && typeof arg === 'object') return new Map();
        return null;
      },
    },
  };

  const rosterChannel = {
    id: 'roster-channel',
    type: ChannelType.GuildText,
    isTextBased: () => true,
    async send(payload) {
      const message = {
        id: 'roster-panel-message',
        edit: async () => {},
      };
      rosterPanelMessages.push({ payload, message });
      return message;
    },
    messages: {
      async fetch() {
        throw Object.assign(new Error('Unknown Message'), { code: 10008 });
      },
    },
  };

  const listChannel = {
    id: 'list-channel',
    type: ChannelType.GuildText,
    isTextBased: () => true,
    async send(payload) {
      listSequence += 1;
      const message = {
        id: `list-message-${listSequence}`,
        channelId: 'list-channel',
        edit: async () => {},
      };
      listMessages.push({ payload, message });
      return message;
    },
    messages: {
      async fetch(id) {
        return listMessages.find((item) => item.message.id === id)?.message ?? null;
      },
    },
  };

  const client = {
    guilds: {
      async fetch() {
        return guild;
      },
    },
    channels: {
      async fetch(id) {
        if (id === 'roster-channel') return rosterChannel;
        if (id === 'list-channel') return listChannel;
        throw new Error(`unexpected channel ${id}`);
      },
    },
    users: {
      async fetch(id) {
        return {
          id,
          async send(payload) {
            dms.push({ userId: id, content: payload.content });
          },
        };
      },
    },
  };

  return { client, dms, listMessages, rosterPanelMessages, guild };
}

const CONFIG = {
  guildId: 'guild-1',
  rchdAdminChannelId: 'admin-channel',
  rchdRosterChannelId: 'roster-channel',
  rchdListChannelId: 'list-channel',
  rchdHonorRoleId: null,
};

test('rchd заявка: аспект сохраняется и виден офицерам', async (t) => {
  const { rchdStore } = await setupStores(t);
  const logger = createLogger();
  const sent = [];
  const adminChannel = {
    id: 'admin-channel',
    type: ChannelType.GuildText,
    async send(payload) {
      sent.push(payload);
      return { id: 'application-message', async delete() {} };
    },
  };
  const client = {
    channels: {
      async fetch(id) {
        assert.equal(id, 'admin-channel');
        return adminChannel;
      },
    },
  };
  const fields = {
    getTextInputValue(id) {
      if (id === 'nick') return 'Тестер';
      if (id === 'honor') return '5000';
      throw new Error(`unexpected text input ${id}`);
    },
    getStringSelectValues(id) {
      if (id === 'characterClass') return ['warrior'];
      if (id === 'aspect') return ['support'];
      throw new Error(`unexpected select ${id}`);
    },
    getCheckbox(id) {
      if (id === 'canTransferClass') return false;
      throw new Error(`unexpected checkbox ${id}`);
    },
  };
  const interaction = makeInteraction({
    customId: 'rchd:signup-modal',
    userId: '423456789012345678',
    fields,
  });

  await handleRchdSignupModal(
    interaction,
    { config: CONFIG, client, rchdStore, logger },
    new Date('2026-12-29T10:00:00Z'),
  );

  assert.equal(sent.length, 1);
  const embed = sent[0].embeds[0].toJSON();
  const fieldsByName = embedFields(embed);
  assert.match(fieldsByName['Аспект'], /<:AP:1587420194148450455>/);
  assert.match(fieldsByName['Аспект'], /Поддержка/);

  const created = rchdStore.findPendingByUser('423456789012345678');
  assert.equal(created.aspect, 'support');
  assert.equal(created.characterClass, 'warrior');
  assert.match(interaction.edits.at(-1).content, /Поддержка/);
});

test('rchd заявка: без аспекта заявка не создаётся', async (t) => {
  const { rchdStore } = await setupStores(t);
  const logger = createLogger();
  let sentCount = 0;
  const adminChannel = {
    id: 'admin-channel',
    type: ChannelType.GuildText,
    async send() {
      sentCount += 1;
      return { id: 'application-message', async delete() {} };
    },
  };
  const client = { channels: { async fetch() { return adminChannel; } } };
  const fields = {
    getTextInputValue(id) {
      if (id === 'nick') return 'Тестер';
      if (id === 'honor') return '5000';
      throw new Error(`unexpected text input ${id}`);
    },
    getStringSelectValues(id) {
      if (id === 'characterClass') return ['warrior'];
      if (id === 'aspect') throw new Error('ModalSubmitInteractionFieldNotFound');
      throw new Error(`unexpected select ${id}`);
    },
    getCheckbox() {
      return false;
    },
  };
  const interaction = makeInteraction({
    customId: 'rchd:signup-modal',
    userId: '423456789012345678',
    fields,
  });

  await handleRchdSignupModal(
    interaction,
    { config: CONFIG, client, rchdStore, logger },
    new Date('2026-12-29T10:00:00Z'),
  );

  assert.equal(sentCount, 0);
  assert.match(interaction.edits.at(-1).content, /Выберите аспект/);
  assert.equal(rchdStore.findPendingByUser('423456789012345678'), null);
});

test('rchd roster: аспект обязателен, сохраняется в составе и в ручной заявке', async (t) => {
  const { rchdStore, rchdRosterStore } = await setupStores(t);
  await acceptedApplication(rchdStore, 'player-1');
  const { client } = buildClient();
  const logger = createLogger();
  const ctx = { config: CONFIG, client, logger, rchdStore, rchdRosterStore };

  const open = makeInteraction({ customId: 'rchd-roster:open:attack' });
  await handleRchdRosterOpen(open, ctx);
  assert.equal(open.replies.length, 1);
  const draftId = draftIdFrom(open.replies[0]);

  await handleRchdRosterClass(
    makeInteraction({ customId: `rchd-roster:class:${draftId}`, values: ['barbarian'] }),
    ctx,
  );
  await handleRchdRosterUsers(
    makeInteraction({ customId: `rchd-roster:users:${draftId}`, values: ['player-1'] }),
    ctx,
  );
  const addWithoutAspect = makeInteraction({ customId: `rchd-roster:add:${draftId}` });
  await handleRchdRosterAdd(addWithoutAspect, ctx);
  assert.match(addWithoutAspect.replies[0].content, /класс, аспект и игроков/);
  assert.equal(addWithoutAspect.updates.length, 0);

  const aspectSelect = makeInteraction({
    customId: `rchd-roster:aspect:${draftId}`,
    values: ['defense'],
  });
  await handleRchdRosterAspect(aspectSelect, ctx);
  const aspectEmbed = aspectSelect.updates[0].embeds[0].toJSON();
  assert.match(aspectEmbed.description, /Аспект: <:AZ:1587420209466310676> \*\*Защита\*\*/);

  const add = makeInteraction({ customId: `rchd-roster:add:${draftId}` });
  await handleRchdRosterAdd(add, ctx);
  assert.equal(add.replies.length, 0);
  const addedEmbed = add.updates[0].embeds[0].toJSON();
  assert.match(addedEmbed.description, /1\/12/);
  assert.match(
    embedFields(addedEmbed)['Текущий состав'],
    /<@player-1> <:AZ:1587420209466310676>/,
  );
  const addedButtons = payloadComponents(add.updates[0]);
  assert.equal(
    addedButtons.find((item) => item.custom_id === `rchd-roster:add:${draftId}`).disabled,
    true,
  );

  await handleRchdRosterUsers(
    makeInteraction({ customId: `rchd-roster:users:${draftId}`, values: ['player-1'] }),
    ctx,
  );
  const remove = makeInteraction({ customId: `rchd-roster:remove:${draftId}` });
  await handleRchdRosterRemove(remove, ctx);
  const removedEmbed = remove.updates[0].embeds[0].toJSON();
  assert.match(embedFields(removedEmbed)['Текущий состав'], /Пока никого не выбрано/);

  await handleRchdRosterClass(
    makeInteraction({ customId: `rchd-roster:class:${draftId}`, values: ['priest'] }),
    ctx,
  );
  await handleRchdRosterAspect(
    makeInteraction({ customId: `rchd-roster:aspect:${draftId}`, values: ['healing'] }),
    ctx,
  );
  await handleRchdRosterUsers(
    makeInteraction({ customId: `rchd-roster:users:${draftId}`, values: ['player-2'] }),
    ctx,
  );
  const addQueued = makeInteraction({ customId: `rchd-roster:add:${draftId}` });
  await handleRchdRosterAdd(addQueued, ctx);
  const queuedEmbed = addQueued.updates[0].embeds[0].toJSON();
  assert.match(
    queuedEmbed.description,
    /Не подавал заявку: <@player-2>.*Жрецы, <:AI:1587420176431976518> Исцеление/,
  );
  assert.equal(addQueued.updates[0].components.length, 5);

  const classify = makeInteraction({
    customId: `rchd-roster:classify:${draftId}:player-2:priest:honor`,
  });
  await handleRchdRosterClassify(classify, ctx);
  assert.equal(classify.updates.length, 1);
  const classifiedEmbed = classify.updates[0].embeds[0].toJSON();
  assert.match(
    embedFields(classifiedEmbed)['Текущий состав'],
    /<@player-2> <:AI:1587420176431976518>/,
  );
  const manual = rchdStore.findActiveByUser('player-2');
  assert.equal(manual.characterClass, 'priest');
  assert.equal(manual.aspect, 'healing');
  assert.equal(manual.decision, 'honor');
});

test('rchd roster: публикация показывает смайлики аспектов и пишет аспект в ЛС', async (t) => {
  const { rchdStore, rchdRosterStore } = await setupStores(t);
  const players = Array.from({ length: 12 }, (_, index) => `player-${index + 1}`);
  for (const id of players) {
    await acceptedApplication(rchdStore, id);
  }
  const { client, dms, listMessages } = buildClient();
  const logger = createLogger();
  const ctx = { config: CONFIG, client, logger, rchdStore, rchdRosterStore };

  const open = makeInteraction({ customId: 'rchd-roster:open:attack' });
  await handleRchdRosterOpen(open, ctx);
  const draftId = draftIdFrom(open.replies[0]);

  await handleRchdRosterClass(
    makeInteraction({ customId: `rchd-roster:class:${draftId}`, values: ['bard'] }),
    ctx,
  );
  await handleRchdRosterAspect(
    makeInteraction({ customId: `rchd-roster:aspect:${draftId}`, values: ['attack'] }),
    ctx,
  );
  await handleRchdRosterUsers(
    makeInteraction({
      customId: `rchd-roster:users:${draftId}`,
      values: players.slice(0, 6),
    }),
    ctx,
  );
  await handleRchdRosterAdd(
    makeInteraction({ customId: `rchd-roster:add:${draftId}` }),
    ctx,
  );

  await handleRchdRosterClass(
    makeInteraction({ customId: `rchd-roster:class:${draftId}`, values: ['barbarian'] }),
    ctx,
  );
  await handleRchdRosterAspect(
    makeInteraction({ customId: `rchd-roster:aspect:${draftId}`, values: ['defense'] }),
    ctx,
  );
  await handleRchdRosterUsers(
    makeInteraction({
      customId: `rchd-roster:users:${draftId}`,
      values: players.slice(6),
    }),
    ctx,
  );
  const secondAdd = makeInteraction({ customId: `rchd-roster:add:${draftId}` });
  await handleRchdRosterAdd(secondAdd, ctx);
  assert.match(secondAdd.updates[0].embeds[0].toJSON().description, /12\/12/);

  const opponentButton = makeInteraction({ customId: `rchd-roster:opponent:${draftId}` });
  await handleRchdRosterOpponent(opponentButton, ctx);
  assert.equal(opponentButton.modals.length, 1);
  const opponentModal = makeInteraction({
    customId: `rchd-roster:opponent-modal:${draftId}`,
    fields: {
      getTextInputValue(id) {
        assert.equal(id, 'opponent');
        return 'Враги';
      },
    },
  });
  await handleRchdRosterOpponentModal(opponentModal, ctx);
  assert.equal(opponentModal.updates.length, 1);

  const publish = makeInteraction({ customId: `rchd-roster:publish:${draftId}` });
  await handleRchdRosterPublish(publish, ctx);
  assert.equal(publish.replies.length, 0);
  assert.match(publish.edits.at(-1).content, /опубликован/);

  assert.equal(listMessages.length, 1);
  const published = listMessages[0].payload.embeds[0].toJSON();
  assert.match(published.description, /\*\*Барды:\*\*/);
  assert.match(published.description, /\*\*Варвары:\*\*/);
  assert.match(published.description, /<@player-1> <:AA:1587420151614148618>/);
  assert.match(published.description, /<@player-7> <:AZ:1587420209466310676>/);

  const saved = rchdRosterStore.get('attack');
  assert.equal(saved.aspects['player-1'], 'attack');
  assert.equal(saved.aspects['player-7'], 'defense');
  assert.equal(saved.classes.bard.length, 6);
  assert.equal(saved.classes.barbarian.length, 6);

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(dms.length, 12);
  const firstDm = dms.find((item) => item.userId === 'player-1');
  assert.match(firstDm.content, /Класс: \*\*Барды\*\*\./);
  assert.match(firstDm.content, /Аспект: <:AA:1587420151614148618> \*\*Нападение\*\*\./);
  const seventhDm = dms.find((item) => item.userId === 'player-7');
  assert.match(seventhDm.content, /Класс: \*\*Варвары\*\*\./);
  assert.match(seventhDm.content, /Аспект: <:AZ:1587420209466310676> \*\*Защита\*\*\./);
});
