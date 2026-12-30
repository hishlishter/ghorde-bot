import {
  ChannelType,
  EmbedBuilder,
  SlashCommandBuilder,
  SlashCommandChannelOption,
  SlashCommandStringOption,
} from 'discord.js';
import { COLORS } from '../content.js';

export const SAY_COMMAND_NAME = 'say';

export function buildSayCommand() {
  const channel = new SlashCommandChannelOption()
    .setName('channel')
    .setDescription('Канал, куда отправить сообщение')
    .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setRequired(true);

  const text = new SlashCommandStringOption()
    .setName('text')
    .setDescription('Текст сообщения')
    .setMaxLength(2000)
    .setRequired(true);

  const embed = new SlashCommandStringOption()
    .setName('embed')
    .setDescription('Отправить как embed')
    .addChoices(
      { name: 'Нет, обычным сообщением', value: 'no' },
      { name: 'Да, красивым блоком', value: 'yes' },
    )
    .setRequired(false);

  const title = new SlashCommandStringOption()
    .setName('title')
    .setDescription('Заголовок, если выбран embed')
    .setMaxLength(256)
    .setRequired(false);

  const mentions = new SlashCommandStringOption()
    .setName('mentions')
    .setDescription('Разрешить упоминания @everyone/@role')
    .addChoices(
      { name: 'Нет', value: 'no' },
      { name: 'Да', value: 'yes' },
    )
    .setRequired(false);

  return new SlashCommandBuilder()
    .setName(SAY_COMMAND_NAME)
    .setDescription('Отправить сообщение от имени бота')
    .addChannelOption(channel)
    .addStringOption(text)
    .addStringOption(embed)
    .addStringOption(title)
    .addStringOption(mentions);
}

export function buildSayPayload({ text, embed = false, title = '', allowMentions = false }) {
  const content = String(text ?? '').replace(/\\n/g, '\n').trim();
  const allowedMentions = allowMentions
    ? { parse: ['users', 'roles', 'everyone'] }
    : { parse: [] };

  if (!embed) {
    return { content, allowedMentions };
  }

  const builder = new EmbedBuilder()
    .setColor(COLORS.brand)
    .setDescription(content);

  const safeTitle = String(title ?? '').trim();
  if (safeTitle) builder.setTitle(safeTitle.slice(0, 256));

  return { embeds: [builder], allowedMentions };
}
