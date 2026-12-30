import { ChannelType } from 'discord.js';
import { buildPanelComponents, buildPanelEmbed } from '../lib/discord-ui.js';

/**
 * Публикует или обновляет сообщение с кнопкой «Заполнить заявку»
 * в канале «как вступить».
 */
export async function ensurePanel(client, config, store, logger) {
  const channel = await client.channels.fetch(config.panelChannelId);
  if (
    !channel ||
    (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)
  ) {
    throw new Error('PANEL_CHANNEL_ID должен указывать на текстовый канал.');
  }

  const payload = {
    embeds: [buildPanelEmbed()],
    components: buildPanelComponents(),
    allowedMentions: { parse: [] },
  };

  const meta = store.getPanel();
  let message = null;

  if (meta.panelMessageId && meta.panelChannelId === channel.id) {
    try {
      message = await channel.messages.fetch(meta.panelMessageId);
      await message.edit(payload);
    } catch (error) {
      // Новую панель публикуем только если старой действительно больше нет.
      // При сетевом таймауте оставляем прежнюю панель, чтобы не создавать дубль.
      if (Number(error?.code) !== 10008) throw error;
      logger.warn({ err: error }, 'Старая панель не найдена, публикуем новую');
      message = null;
    }
  }

  if (!message) {
    message = await channel.send(payload);
  }

  await store.setPanel(channel.id, message.id);
  logger.info({ messageId: message.id }, 'Панель подачи заявки опубликована');
  return message;
}

export async function ensurePanelOnReady(client, config, store, logger) {
  try {
    await ensurePanel(client, config, store, logger);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось опубликовать панель подачи заявки');
  }
}
