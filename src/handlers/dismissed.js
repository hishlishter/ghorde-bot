import { ChannelType, MessageFlags } from 'discord.js';
import {
  DISMISSED_ADD_BUTTON_ID,
  DISMISSED_ADD_MODAL_ID,
  DISMISSED_PAGE_PREFIX,
  DISMISSED_PAGE_SIZE,
  DISMISSED_SEARCH_BUTTON_ID,
  DISMISSED_SEARCH_MODAL_ID,
  buildDismissedAddModal,
  buildDismissedListComponents,
  buildDismissedListEmbed,
  buildDismissedPanelComponents,
  buildDismissedPanelEmbed,
  buildDismissedSearchEmbed,
  buildDismissedSearchModal,
  dismissedPageCount,
  parseWarned,
} from '../lib/dismissed-ui.js';
import { upsertChannelMessage } from '../lib/panel-message.js';

async function listPage(client, config, store, page, logger) {
  const channel = await client.channels.fetch(config.dismissedChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('DISMISSED_CHANNEL_ID должен указывать на текстовый канал');
  }

  const records = store.list();
  const totalPages = dismissedPageCount(records);
  const safePage = Math.min(Math.max(page, 0), totalPages - 1);

  const meta = store.getMeta();
  const message = await upsertChannelMessage(
    channel,
    meta.listChannelId === channel.id ? meta.listMessageId : null,
    {
      attachments: [],
      embeds: [buildDismissedListEmbed(records, safePage)],
      components: buildDismissedListComponents(safePage, totalPages),
    },
  );

  await store.setMeta({ listChannelId: channel.id, listMessageId: message.id });
  return { message, page: safePage, totalPages };
}

async function ensurePanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.dismissedChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('DISMISSED_CHANNEL_ID должен указывать на текстовый канал');
  }

  const payload = {
    embeds: [buildDismissedPanelEmbed()],
    components: buildDismissedPanelComponents(),
    allowedMentions: { parse: [] },
  };
  const meta = store.getMeta();
  const message = await upsertChannelMessage(
    channel,
    meta.panelChannelId === channel.id ? meta.panelMessageId : null,
    payload,
  );
  await store.setMeta({ panelChannelId: channel.id, panelMessageId: message.id });
}

export async function ensureDismissed(client, config, store, logger) {
  try {
    await listPage(client, config, store, 0, logger);
    await ensurePanel(client, config, store, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось подготовить раздел отчисленных');
  }
}

export async function handleDismissedAddButton(interaction, ctx) {
  if (!ctx.dismissedStore) return;
  if (interaction.channelId !== ctx.config.dismissedChannelId) {
    await interaction.reply({
      content: '⛔ Добавлять отчисленных можно только в админ-канале.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  await interaction.showModal(buildDismissedAddModal());
}

export async function handleDismissedAddModal(interaction, ctx) {
  const { config, client, dismissedStore, logger } = ctx;
  if (!dismissedStore) return;
  if (interaction.channelId !== config.dismissedChannelId) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply({ content: '⛔ Нет доступа.' });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const nick = interaction.fields.getTextInputValue('nick').trim();
  if (!nick) {
    await interaction.editReply({ content: '⚠️ Укажите ник игрока.' });
    return;
  }

  try {
    const record = await dismissedStore.add({
      nick,
      reason: interaction.fields.getTextInputValue('reason'),
      warned: parseWarned(interaction.fields.getTextInputValue('warned')),
      balance: interaction.fields.getTextInputValue('balance'),
      comment: interaction.fields.getTextInputValue('comment'),
    });
    await listPage(client, config, dismissedStore, 0, logger);
    await interaction.editReply({
      content: `✅ **${record.nick}** добавлен в список отчисленных.`,
    });
  } catch (error) {
    logger.error({ err: error }, 'Не удалось добавить отчисленного');
    await interaction.editReply({ content: '⚠️ Не удалось добавить запись.' });
  }
}

export async function handleDismissedSearchButton(interaction, ctx) {
  if (!ctx.dismissedStore) return;
  if (interaction.channelId !== ctx.config.dismissedChannelId) {
    await interaction.reply({
      content: '⛔ Поиск доступен только в админ-канале.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  await interaction.showModal(buildDismissedSearchModal());
}

export async function handleDismissedSearchModal(interaction, ctx) {
  const { config, dismissedStore, logger } = ctx;
  if (!dismissedStore) return;
  if (interaction.channelId !== config.dismissedChannelId) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply({ content: '⛔ Нет доступа.' });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const query = interaction.fields.getTextInputValue('query').trim();
  try {
    const records = dismissedStore.search(query);
    await interaction.editReply({
      embeds: [buildDismissedSearchEmbed(query, records)],
    });
  } catch (error) {
    logger.error({ err: error, query }, 'Не удалось найти отчисленного');
    await interaction.editReply({ content: '⚠️ Не удалось выполнить поиск.' });
  }
}

export async function handleDismissedPageButton(interaction, ctx) {
  const { config, client, dismissedStore, logger } = ctx;
  if (!dismissedStore) return;
  if (interaction.channelId !== config.dismissedChannelId) {
    await interaction.deferUpdate();
    return;
  }

  const page = Number(interaction.customId.slice(DISMISSED_PAGE_PREFIX.length).split(':')[0]);
  if (!Number.isInteger(page) || page < 0) {
    await interaction.deferUpdate();
    return;
  }

  await interaction.deferUpdate();
  try {
    const records = dismissedStore.list();
    const totalPages = dismissedPageCount(records);
    const safePage = Math.min(page, totalPages - 1);
    await interaction.editReply({
      attachments: [],
      embeds: [buildDismissedListEmbed(records, safePage)],
      components: buildDismissedListComponents(safePage, totalPages),
    });
  } catch (error) {
    logger.error({ err: error, page }, 'Не удалось переключить страницу отчисленных');
  }
}

export {
  DISMISSED_ADD_BUTTON_ID,
  DISMISSED_SEARCH_BUTTON_ID,
  DISMISSED_PAGE_PREFIX,
  DISMISSED_ADD_MODAL_ID,
  DISMISSED_SEARCH_MODAL_ID,
  DISMISSED_PAGE_SIZE,
};
