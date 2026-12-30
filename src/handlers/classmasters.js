import { ChannelType, MessageFlags } from 'discord.js';
import {
  CLASSMASTERS_EDIT_BUTTON_ID,
  CLASSMASTERS_MODAL_PREFIX,
  CLASSMASTERS_SELECT_ID,
  buildClassmastersClassSelect,
  buildClassmastersEditModal,
  buildClassmastersEmbed,
  buildClassmastersPanelComponents,
  buildClassmastersPanelEmbed,
  classLabel,
} from '../lib/classmasters-ui.js';
import { upsertChannelMessage } from '../lib/panel-message.js';

async function publishTable(client, config, store, logger) {
  const channel = await client.channels.fetch(config.classmastersChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('CLASSMASTERS_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const table = buildClassmastersEmbed(store.getClasses());
  if (!table) throw new Error('Не удалось собрать таблицу классмастеров');

  const meta = store.getMeta();
  const message = await upsertChannelMessage(
    channel,
    meta.tableChannelId === channel.id ? meta.tableMessageId : null,
    {
      content: '',
      embeds: [table],
      attachments: [],
      components: [],
      allowedMentions: { parse: [] },
    },
  );

  await store.setMeta({
    tableChannelId: channel.id,
    tableMessageId: message.id,
  });
  logger.info({ messageId: message.id }, 'Таблица классмастеров опубликована');
}

async function ensurePanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.classmastersAdminChannelId);
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) {
    throw new Error('CLASSMASTERS_ADMIN_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = {
    embeds: [buildClassmastersPanelEmbed()],
    components: buildClassmastersPanelComponents(),
    allowedMentions: { parse: [] },
  };
  const meta = store.getMeta();
  const message = await upsertChannelMessage(
    channel,
    meta.panelChannelId === channel.id ? meta.panelMessageId : null,
    payload,
  );

  await store.setMeta({
    panelChannelId: channel.id,
    panelMessageId: message.id,
  });
}

export async function ensureClassmasters(client, config, store, logger) {
  try {
    await publishTable(client, config, store, logger);
    await ensurePanel(client, config, store, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось подготовить раздел классмастеров');
  }
}

export async function handleClassmastersEditButton(interaction, ctx) {
  const { config, client } = ctx;
  if (!ctx.classmastersStore) return;
  if (interaction.channelId !== config.classmastersAdminChannelId) {
    await interaction.reply({
      content: '⛔ Редактировать классмастеров можно только в админ-канале.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!interaction.guild) return;
  await interaction.reply({
    content: 'Выберите класс для редактирования:',
    components: buildClassmastersClassSelect(),
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleClassmastersSelect(interaction, ctx) {
  const { config, classmastersStore } = ctx;
  if (!classmastersStore) return;
  if (interaction.channelId !== config.classmastersAdminChannelId) {
    await interaction.deferUpdate();
    return;
  }
  const key = interaction.values[0];
  if (!key) {
    await interaction.deferUpdate();
    return;
  }
  await interaction.showModal(
    buildClassmastersEditModal(key, classmastersStore.getClass(key)),
  );
}

export async function handleClassmastersModal(interaction, ctx) {
  const { config, client, classmastersStore, logger } = ctx;
  if (!classmastersStore) return;
  if (interaction.channelId !== config.classmastersAdminChannelId) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply({ content: '⛔ Нет доступа.' });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const key = interaction.customId.slice(CLASSMASTERS_MODAL_PREFIX.length);
  const users = [...interaction.fields.getSelectedUsers('masters', true).values()]
    .filter((user) => !user.bot)
    .map((user) => ({
      id: user.id,
      name:
        interaction.guild?.members.cache.get(user.id)?.displayName ??
        user.globalName ??
        user.username,
    }));

  try {
    await classmastersStore.setClass(key, users);
    await publishTable(client, config, classmastersStore, logger);
    await interaction.editReply({
      content:
        users.length > 0
          ? `✅ **${classLabel(key)}**: ${users.map((user) => `<@${user.id}>`).join(', ')}.`
          : `✅ **${classLabel(key)}**: список очищен.`,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.error({ err: error, key }, 'Не удалось обновить классмастеров');
    await interaction.editReply({ content: '⚠️ Не удалось обновить таблицу.' });
  }
}

export {
  CLASSMASTERS_EDIT_BUTTON_ID,
  CLASSMASTERS_SELECT_ID,
  CLASSMASTERS_MODAL_PREFIX,
};
