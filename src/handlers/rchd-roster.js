import { randomUUID } from 'node:crypto';
import { ChannelType, MessageFlags } from 'discord.js';
import {
  RCHD_CLASSES,
  RCHD_ROSTER_ADD_PREFIX,
  RCHD_ROSTER_ASPECT_PREFIX,
  RCHD_ROSTER_CANCEL_PREFIX,
  RCHD_ROSTER_CLASSIFY_PREFIX,
  RCHD_ROSTER_CLASS_PREFIX,
  RCHD_ROSTER_EDIT_PREFIX,
  RCHD_ROSTER_OPEN_PREFIX,
  RCHD_ROSTER_OPPONENT_MODAL_PREFIX,
  RCHD_ROSTER_OPPONENT_PREFIX,
  RCHD_ROSTER_PUBLISH_PREFIX,
  RCHD_ROSTER_REMOVE_PREFIX,
  RCHD_ROSTER_USERS_PREFIX,
  buildBuilderComponents,
  buildBuilderEmbed,
  buildOpponentModal,
  buildRosterEmbed,
  buildRosterPanelComponents,
  buildRosterPanelEmbed,
  classLabel,
  nextRchdDate,
  rosterMissingAspectIds,
  rosterUserIds,
} from '../lib/rchd-roster-ui.js';
import { aspectEmoji, aspectLabel, isRchdAspect } from '../lib/aspect-emojis.js';
import { refreshMemberCache } from '../lib/member-cache.js';
import { upsertChannelMessage } from '../lib/panel-message.js';
import { syncRchdRosterHonorRoles } from '../lib/rchd-roster-honor-sync.js';

const drafts = new Map();

function draftIdFrom(customId, prefix) {
  return customId.slice(prefix.length);
}

function draftFor(interaction, prefix) {
  const id = draftIdFrom(interaction.customId, prefix);
  const draft = drafts.get(id);
  if (!draft) return null;
  if (draft.createdBy !== interaction.user.id) return null;
  return draft;
}

function builderPayload(draft, applications) {
  return {
    embeds: [buildBuilderEmbed(draft, applications)],
    components: buildBuilderComponents(draft),
  };
}

async function loadMemberNames(client, config, ids) {
  if (ids.length === 0) return {};
  try {
    const guild = await client.guilds.fetch(config.guildId);
    const members = await Promise.all(
      ids.map((id) => guild.members.fetch(id).catch(() => null)),
    );
    return Object.fromEntries(
      members.filter(Boolean).map((member) => [member.id, member.displayName]),
    );
  } catch {
    return {};
  }
}

async function updateBuilder(interaction, draft, applications) {
  await interaction.update(builderPayload(draft, applications));
}

export async function ensureRchdRosterPanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.rchdRosterChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('RCHD_ROSTER_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = {
    embeds: [buildRosterPanelEmbed()],
    components: buildRosterPanelComponents(store.getAll()),
    allowedMentions: { parse: [] },
  };
  const meta = store.getPanel();
  const message = await upsertChannelMessage(
    channel,
    meta.panelChannelId === channel.id ? meta.panelMessageId : null,
    payload,
  );

  await store.setPanel(channel.id, message.id);
  logger.info({ messageId: message.id }, 'Панель списков РЧД опубликована');
}

export async function handleRchdRosterOpen(interaction, ctx) {
  const { config, client, logger, rchdStore, rchdRosterStore } = ctx;
  if (!rchdStore || !rchdRosterStore) return;
  if (interaction.channelId !== config.rchdRosterChannelId) {
    await interaction.reply({
      content: '⛔ Собирать рейд можно только в админ-канале списков РЧД.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const type = interaction.customId.slice(RCHD_ROSTER_OPEN_PREFIX.length);
  if (type !== 'attack' && type !== 'defense') return;

  const draft = {
    id: randomUUID(),
    type,
    classes: {},
    aspects: {},
    pendingClass: null,
    pendingAspect: null,
    pendingUsers: [],
    memberNames: {},
    opponent: '',
    raidDate: nextRchdDate(),
    createdBy: interaction.user.id,
  };
  drafts.set(draft.id, draft);

  await interaction.reply({
    ...builderPayload(draft, rchdStore.listActiveApplications()),
    flags: MessageFlags.Ephemeral,
  });
  // Кэш участников нужен только для следующих шагов — обновляем в фоне,
  // не задерживая ответ на нажатие кнопки.
  void refreshMemberCache(client, config, logger);
}

export async function handleRchdRosterEdit(interaction, ctx) {
  const { config, client, logger, rchdStore, rchdRosterStore } = ctx;
  if (!rchdStore || !rchdRosterStore) return;
  if (interaction.channelId !== config.rchdRosterChannelId) {
    await interaction.reply({
      content: '⛔ Редактировать список можно только в админ-канале списков РЧД.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const type = interaction.customId.slice(RCHD_ROSTER_EDIT_PREFIX.length);
  const roster = rchdRosterStore.get(type);
  if (!roster) {
    await interaction.reply({
      content: '⚠️ Для этого рейда ещё нет опубликованного списка.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (roster.lockedAt) {
    await interaction.reply({
      content: '🔒 Список закрыт. Создайте новый список на следующую неделю.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await refreshMemberCache(client, config, logger);

  const draft = {
    id: randomUUID(),
    type,
    classes: structuredClone(roster.classes),
    aspects: structuredClone(roster.aspects ?? {}),
    pendingClass: null,
    pendingAspect: null,
    pendingUsers: [],
    memberNames: await loadMemberNames(client, config, rosterUserIds(roster)),
    opponent: roster.opponent ?? '',
    raidDate: roster.raidDate ?? nextRchdDate(),
    createdBy: interaction.user.id,
    messageId: roster.messageId,
    channelId: roster.channelId,
    lockedAt: roster.lockedAt ?? null,
    editing: true,
  };
  drafts.set(draft.id, draft);

  await interaction.editReply(builderPayload(draft, rchdStore.listActiveApplications()));
}

export async function handleRchdRosterOpponent(interaction, ctx) {
  const draft = draftFor(interaction, RCHD_ROSTER_OPPONENT_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }
  await interaction.showModal(buildOpponentModal(draft));
}

export async function handleRchdRosterOpponentModal(interaction, ctx) {
  const { rchdStore } = ctx;
  const draft = draftFor(interaction, RCHD_ROSTER_OPPONENT_MODAL_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }
  const opponent = interaction.fields.getTextInputValue('opponent').trim();
  if (!opponent) {
    await interaction.reply({
      content: '⚠️ Укажите название гильдии соперника.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  draft.opponent = opponent.slice(0, 80);
  await updateBuilder(interaction, draft, rchdStore.listActiveApplications());
}

export async function handleRchdRosterClass(interaction, ctx) {
  const { rchdStore } = ctx;
  const draft = draftFor(interaction, RCHD_ROSTER_CLASS_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }
  draft.pendingClass = interaction.values[0] ?? null;
  await updateBuilder(interaction, draft, rchdStore.listActiveApplications());
}

export async function handleRchdRosterAspect(interaction, ctx) {
  const { rchdStore } = ctx;
  const draft = draftFor(interaction, RCHD_ROSTER_ASPECT_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }
  const aspect = interaction.values[0] ?? null;
  draft.pendingAspect = isRchdAspect(aspect) ? aspect : null;
  await updateBuilder(interaction, draft, rchdStore.listActiveApplications());
}

export async function handleRchdRosterUsers(interaction, ctx) {
  const { rchdStore } = ctx;
  const draft = draftFor(interaction, RCHD_ROSTER_USERS_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }
  draft.pendingUsers = [...interaction.values];
  await updateBuilder(interaction, draft, rchdStore.listActiveApplications());
}

export async function handleRchdRosterRemove(interaction, ctx) {
  const { rchdStore } = ctx;
  const draft = draftFor(interaction, RCHD_ROSTER_REMOVE_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }

  const currentIds = new Set(rosterUserIds(draft));
  const remove = new Set((draft.pendingUsers ?? []).filter((id) => currentIds.has(id)));
  if (remove.size === 0) {
    await interaction.reply({
      content: '⚠️ Выберите в списке игроков тех, кто уже в составе.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  for (const item of RCHD_CLASSES) {
    draft.classes[item.key] = (draft.classes[item.key] ?? []).filter(
      (id) => !remove.has(id),
    );
  }
  if (draft.aspects) {
    for (const id of remove) delete draft.aspects[id];
  }
  draft.pendingUsers = [];
  await updateBuilder(interaction, draft, rchdStore.listActiveApplications());
}

export async function handleRchdRosterAdd(interaction, ctx) {
  const { config, client, rchdStore, rchdRosterStore } = ctx;
  const draft = draftFor(interaction, RCHD_ROSTER_ADD_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }

  const aspect = draft.pendingAspect;
  if (!draft.pendingClass || !isRchdAspect(aspect) || draft.pendingUsers.length === 0) {
    await interaction.reply({
      content: '⚠️ Сначала выберите класс, аспект и игроков.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!RCHD_CLASSES.some((item) => item.key === draft.pendingClass)) {
    await interaction.reply({
      content: '⚠️ Выберите класс.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const otherType = draft.type === 'attack' ? 'defense' : 'attack';
  const other = rchdRosterStore.get(otherType);
  const otherIds = new Set(other ? rosterUserIds(other) : []);
  const already = new Set(rosterUserIds(draft));
  const total = already.size;
  const blocked = draft.pendingUsers.filter((id) => otherIds.has(id));
  const incoming = draft.pendingUsers.filter((id) => !otherIds.has(id));
  const applicationIds = new Set(
    rchdStore.listActiveApplications().map((application) => application.userId),
  );
  const needClassification = incoming.filter(
    (id) => !already.has(id) && !applicationIds.has(id),
  );
  const incomingWithApplication = incoming.filter(
    (id) => !needClassification.includes(id),
  );
  const newIds = incoming.filter((id) => !already.has(id));

  if (blocked.length > 0) {
    await interaction.reply({
      content: `⚠️ Эти игроки уже в другом рейде: ${blocked.map((id) => `<@${id}>`).join(', ')}`,
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (total + newIds.length > 12) {
    await interaction.reply({
      content: `⚠️ В рейде может быть только 12 человек. Сейчас выбрано ${total}.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  for (const item of RCHD_CLASSES) {
    draft.classes[item.key] = (draft.classes[item.key] ?? []).filter(
      (id) => !incomingWithApplication.includes(id),
    );
  }
  draft.classes[draft.pendingClass] ??= [];
  draft.aspects ??= {};
  for (const id of incomingWithApplication) {
    if (!draft.classes[draft.pendingClass].includes(id)) {
      draft.classes[draft.pendingClass].push(id);
    }
    draft.aspects[id] = aspect;
  }
  if (needClassification.length > 0) {
    draft.classificationQueue = [
      ...(draft.classificationQueue ?? []),
      ...needClassification.map((id) => ({
        userId: id,
        classKey: draft.pendingClass,
        aspect,
      })),
    ];
  }
  draft.memberNames = {
    ...(draft.memberNames ?? {}),
    ...(await loadMemberNames(client, config, incomingWithApplication)),
  };
  draft.pendingClass = null;
  draft.pendingAspect = null;
  draft.pendingUsers = [];
  await updateBuilder(interaction, draft, rchdStore.listActiveApplications());
}

export async function handleRchdRosterClassify(interaction, ctx) {
  const { config, client, rchdStore } = ctx;
  const rest = interaction.customId.slice(RCHD_ROSTER_CLASSIFY_PREFIX.length);
  const [draftId, userId, classKey, decision] = rest.split(':');
  const draft = drafts.get(draftId);
  if (!draft || draft.createdBy !== interaction.user.id) {
    await interaction.deferUpdate();
    return;
  }
  if (decision !== 'honor' && decision !== 'full') {
    await interaction.deferUpdate();
    return;
  }
  const queueItem = draft.classificationQueue?.find((item) => item.userId === userId);
  if (!queueItem) {
    await interaction.deferUpdate();
    return;
  }
  const aspect = isRchdAspect(queueItem.aspect) ? queueItem.aspect : null;

  draft.classificationQueue = (draft.classificationQueue ?? []).filter(
    (item) => item.userId !== userId,
  );
  for (const item of RCHD_CLASSES) {
    draft.classes[item.key] = (draft.classes[item.key] ?? []).filter((id) => id !== userId);
  }
  draft.classes[classKey] ??= [];
  if (!draft.classes[classKey].includes(userId)) draft.classes[classKey].push(userId);
  if (aspect) {
    draft.aspects ??= {};
    draft.aspects[userId] = aspect;
  }

  try {
    const existing = rchdStore.findActiveByUser(userId);
    if (existing?.status === 'pending') {
      await rchdStore.updateApplication(existing.id, (item) => {
        item.status = 'accepted';
        item.decision = decision;
        item.decidedAt = new Date().toISOString();
        item.decidedBy = interaction.user.id;
        item.decidedByName = interaction.member?.displayName ?? interaction.user.username;
        item.characterClass = classKey;
        if (aspect) item.aspect = aspect;
        return { changed: true };
      });
    } else if (!existing) {
      const member = await client.guilds
        .fetch(config.guildId)
        .then((guild) => guild.members.fetch(userId))
        .catch(() => null);
      const nick = member?.displayName ?? draft.memberNames?.[userId] ?? userId;
      await rchdStore.createManualApplication({
        guildId: config.guildId,
        channelId: interaction.channelId,
        userId,
        userName: nick,
        nick,
        characterClass: classKey,
        aspect,
        decision,
        decidedBy: interaction.user.id,
        decidedByName: interaction.member?.displayName ?? interaction.user.username,
      });
    }
  } catch (error) {
    if (error.code !== 'RCHD_PENDING') throw error;
  }

  draft.memberNames = {
    ...(draft.memberNames ?? {}),
    ...(await loadMemberNames(client, config, [userId])),
  };
  await updateBuilder(interaction, draft, rchdStore.listActiveApplications());
}

async function notifyRosterMembers(client, config, roster, message, logger, userIds) {
  const link = `https://discord.com/channels/${config.guildId}/${message.channelId}/${message.id}`;
  const classByUser = new Map(
    RCHD_CLASSES.flatMap((item) =>
      (roster.classes[item.key] ?? []).map((id) => [id, item.label]),
    ),
  );
  const aspects = roster.aspects ?? {};
  for (const userId of userIds) {
    try {
      const user = await client.users.fetch(userId);
      const aspect = aspects[userId];
      const aspectLine = isRchdAspect(aspect)
        ? `Аспект: ${aspectEmoji(aspect)} **${aspectLabel(aspect)}**.`
        : 'Аспект: **Не указан**.';
      await user.send({
        content: [
          `⚔️ Вы включены в состав РЧД **${roster.type === 'attack' ? 'АТАКА' : 'ЗАЩИТА'}**.`,
          `Класс: **${classByUser.get(userId) ?? 'Не указан'}**.`,
          aspectLine,
          `Соперник: **${roster.opponent}**.`,
          `Дата: **${roster.raidDate}**.`,
          `Полный список: ${link}`,
        ].join('\n'),
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      logger.warn({ err: error, userId }, 'Не удалось отправить ЛС о составе РЧД');
    }
  }
}

async function notifyRemovedMembers(client, roster, previous, logger) {
  const oldIds = new Set(rosterUserIds(previous));
  for (const id of rosterUserIds(roster)) oldIds.delete(id);
  for (const userId of oldIds) {
    try {
      const user = await client.users.fetch(userId);
      await user.send({
        content: [
          `❌ Вы убраны из состава РЧД **${roster.type === 'attack' ? 'АТАКА' : 'ЗАЩИТА'}**.`,
          `Соперник: **${roster.opponent}**.`,
          `Дата: **${roster.raidDate}**.`,
        ].join('\n'),
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      logger.warn({ err: error, userId }, 'Не удалось отправить ЛС об исключении из РЧД');
    }
  }
}

export async function handleRchdRosterPublish(interaction, ctx) {
  const { config, client, rchdStore, rchdRosterStore, logger } = ctx;
  const draft = draftFor(interaction, RCHD_ROSTER_PUBLISH_PREFIX);
  if (!draft) {
    await interaction.deferUpdate();
    return;
  }

  const ids = rosterUserIds(draft);
  if (ids.length !== 12) {
    await interaction.reply({
      content: `⚠️ Для публикации нужно ровно 12 человек. Сейчас ${ids.length}.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!draft.opponent) {
    await interaction.reply({
      content: '⚠️ Сначала укажите гильдию соперника кнопкой «Соперник».',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  const missingAspects = rosterMissingAspectIds(draft);
  if (missingAspects.length > 0) {
    await interaction.reply({
      content: `⚠️ У некоторых игроков не указан аспект: ${missingAspects
        .map((id) => `<@${id}>`)
        .join(', ')}. Выберите их в списке игроков вместе с классом и аспектом и нажмите «Добавить в класс».`,
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const otherType = draft.type === 'attack' ? 'defense' : 'attack';
  const previous = rchdRosterStore.get(draft.type);
  const other = rchdRosterStore.get(otherType);
  const otherIds = new Set(other ? rosterUserIds(other) : []);
  const blocked = ids.filter((id) => otherIds.has(id));
  if (blocked.length > 0) {
    await interaction.reply({
      content: `⚠️ Эти игроки уже в другом рейде: ${blocked.map((id) => `<@${id}>`).join(', ')}`,
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (draft.lockedAt) {
    await interaction.reply({
      content: '🔒 Список закрыт. Создайте новый список на следующую неделю.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferUpdate();

  const channel = await client.channels.fetch(config.rchdListChannelId).catch(() => null);
  if (!channel?.isTextBased()) {
    await interaction.followUp({
      content: '⚠️ Канал списков РЧД не найден.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    const editing = Boolean(draft.messageId);
    const rosterData = {
      type: draft.type,
      classes: draft.classes,
      aspects: draft.aspects ?? {},
      opponent: draft.opponent,
      raidDate: draft.raidDate,
    };
    let message = null;
    if (draft.messageId) {
      message = await channel.messages.fetch(draft.messageId).catch(() => null);
    }
    if (message) {
      await message.edit({
        embeds: [buildRosterEmbed(rosterData)],
        allowedMentions: { parse: [] },
      });
    } else {
      message = await channel.send({
        embeds: [buildRosterEmbed(rosterData)],
        allowedMentions: { parse: [] },
      });
    }
    await rchdRosterStore.save(draft.type, {
      classes: draft.classes,
      aspects: draft.aspects ?? {},
      opponent: draft.opponent,
      raidDate: draft.raidDate,
      lockedAt: draft.lockedAt ?? null,
      messageId: message.id,
      channelId: channel.id,
      createdBy: draft.createdBy,
      createdAt: new Date().toISOString(),
    });
    await ensureRchdRosterPanel(client, config, rchdRosterStore, logger).catch(() => {});

    drafts.delete(draft.id);
    logger.info({ type: draft.type, count: ids.length }, 'Список РЧД опубликован');
    await interaction.editReply({
      content: `✅ Список **${draft.type === 'attack' ? 'АТАКА' : 'ЗАЩИТА'}** ${editing ? 'обновлён' : 'опубликован'}: <#${channel.id}>`,
      embeds: [],
      components: [],
    });
    void syncRchdRosterHonorRoles(
      client,
      config,
      rchdStore,
      rchdRosterStore,
      logger,
    ).catch(() => {});
    const previousIds = new Set(previous ? rosterUserIds(previous) : []);
    const addedIds = editing ? ids.filter((id) => !previousIds.has(id)) : ids;
    void notifyRosterMembers(client, config, draft, message, logger, addedIds);
    if (editing && previous) {
      void notifyRemovedMembers(client, draft, previous, logger);
    }
  } catch (error) {
    logger.error({ err: error, type: draft.type }, 'Не удалось опубликовать список РЧД');
    await interaction
      .followUp({
        content: '⚠️ Не удалось опубликовать список.',
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }
}

export async function handleRchdRosterCancel(interaction) {
  const draft = draftFor(interaction, RCHD_ROSTER_CANCEL_PREFIX);
  if (draft) drafts.delete(draft.id);
  await interaction.update({ content: 'Сбор состава отменён.', embeds: [], components: [] });
}

export async function restoreRchdRoster(client, config, store, logger) {
  try {
    await ensureRchdRosterPanel(client, config, store, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось восстановить панель списков РЧД');
  }
}

export {
  RCHD_CLASSES,
  RCHD_ROSTER_ADD_PREFIX,
  RCHD_ROSTER_ASPECT_PREFIX,
  RCHD_ROSTER_CANCEL_PREFIX,
  RCHD_ROSTER_CLASSIFY_PREFIX,
  RCHD_ROSTER_CLASS_PREFIX,
  RCHD_ROSTER_EDIT_PREFIX,
  RCHD_ROSTER_OPEN_PREFIX,
  RCHD_ROSTER_OPPONENT_MODAL_PREFIX,
  RCHD_ROSTER_OPPONENT_PREFIX,
  RCHD_ROSTER_PUBLISH_PREFIX,
  RCHD_ROSTER_REMOVE_PREFIX,
  RCHD_ROSTER_USERS_PREFIX,
  classLabel,
};
