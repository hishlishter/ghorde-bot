import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { SAY_COMMAND_NAME, buildSayCommand, buildSayPayload } from '../lib/say-command.js';

export async function ensureSayCommand(client, config, logger) {
  try {
    const guild = await client.guilds.fetch(config.guildId);
    const commands = await guild.commands.fetch();
    const data = buildSayCommand().toJSON();
    const existing = commands.find((command) => command.name === SAY_COMMAND_NAME);

    if (existing) {
      await existing.edit(data);
      logger.info({ commandId: existing.id }, 'Команда /say обновлена');
    } else {
      const created = await guild.commands.create(data);
      logger.info({ commandId: created.id }, 'Команда /say зарегистрирована');
    }
  } catch (error) {
    logger.warn({ err: error }, 'Не удалось зарегистрировать команду /say');
  }
}

export async function handleSayCommand(interaction, ctx) {
  const { config, client, logger } = ctx;

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (interaction.guildId !== config.guildId) {
    await interaction.editReply({ content: '⚠️ Команда работает только на этом сервере.' });
    return;
  }

  const allowed =
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages);
  if (!allowed) {
    await interaction.editReply({
      content: '⛔ Отправлять сообщения от имени бота могут только администраторы.',
    });
    return;
  }

  const text = interaction.options.getString('text', true).trim();
  if (!text) {
    await interaction.editReply({ content: '⚠️ Текст сообщения пуст.' });
    return;
  }

  const targetOption = interaction.options.getChannel('channel', true);
  const target = await Promise.resolve(
    client.channels.cache?.get(targetOption.id) ??
      client.channels.fetch(targetOption.id).catch(() => null),
  );
  if (!target?.isTextBased() || !target.isSendable?.()) {
    await interaction.editReply({ content: '⚠️ Выбранный канал не подходит для отправки.' });
    return;
  }

  const me = interaction.guild.members.me;
  if (
    !target.permissionsFor?.(me)?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
    ])
  ) {
    await interaction.editReply({ content: '⚠️ У бота нет прав на отправку в этот канал.' });
    return;
  }

  const embed = interaction.options.getString('embed') === 'yes';
  const allowMentions = interaction.options.getString('mentions') === 'yes';
  const title = interaction.options.getString('title') ?? '';
  if (embed && !target.permissionsFor?.(me)?.has(PermissionFlagsBits.EmbedLinks)) {
    await interaction.editReply({ content: '⚠️ У бота нет права «Встраивать ссылки» в этом канале.' });
    return;
  }

  try {
    const message = await target.send(
      buildSayPayload({ text, embed, title, allowMentions }),
    );

    const link = `https://discord.com/channels/${config.guildId}/${target.id}/${message.id}`;
    await interaction.editReply({ content: `✅ Сообщение отправлено: ${link}` });

    // Запись в лог-канал не должна задерживать ответ на команду.
    if (config.logChannelId) {
      void (async () => {
        try {
          const logChannel = await Promise.resolve(
            client.channels.cache?.get(config.logChannelId) ??
              client.channels.fetch(config.logChannelId).catch(() => null),
          );
          if (logChannel?.isTextBased()) {
            await logChannel.send({
              content: `📨 **${interaction.user.tag}** отправил сообщение в <#${target.id}>: ${link}`,
              allowedMentions: { parse: [] },
            });
          }
        } catch {
          // Ошибка логирования не влияет на отправку сообщения.
        }
      })();
    }
  } catch (error) {
    logger.error({ err: error, channelId: target.id }, 'Не удалось отправить сообщение через /say');
    await interaction.editReply({ content: '⚠️ Не удалось отправить сообщение.' });
  }
}
