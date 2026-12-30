import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
} from 'discord.js';

export const NICKNAME_REQUEST_BUTTON_ID = 'nickname:request';
export const NICKNAME_REQUEST_MODAL_ID = 'nickname:request-modal';

export function buildNicknamePanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle('Смена ника')
    .setDescription(
      [
        'Если вы сменили игровой ник, нажмите кнопку и отправьте заявку.',
        'Офицер проверит её и изменит ваш ник в Discord.',
      ].join('\n'),
    )
    .setFooter({ text: 'Укажите старый и новый игровой ник' });
}

export function buildNicknamePanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(NICKNAME_REQUEST_BUTTON_ID)
        .setLabel('Запрос на смену ника')
        .setEmoji('✏️')
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function buildNicknameRequestModal() {
  const oldNick = new TextInputBuilder()
    .setCustomId('oldNick')
    .setLabel('Старый игровой ник')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Как вас звали в игре')
    .setMinLength(1)
    .setMaxLength(32)
    .setRequired(true);

  const newNick = new TextInputBuilder()
    .setCustomId('newNick')
    .setLabel('Новый игровой ник')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Ваш новый ник в игре')
    .setMinLength(1)
    .setMaxLength(32)
    .setRequired(true);

  return new ModalBuilder()
    .setCustomId(NICKNAME_REQUEST_MODAL_ID)
    .setTitle('Смена ника')
    .addComponents(
      new ActionRowBuilder().addComponents(oldNick),
      new ActionRowBuilder().addComponents(newNick),
    );
}

export function buildNicknameAdminEmbed(application) {
  const status =
    application.status === 'pending'
      ? '🟡 Ожидает решения'
      : application.status === 'accepted'
        ? '🟢 Ник изменён'
        : '🔴 Отказано';

  return new EmbedBuilder()
    .setColor(
      application.status === 'pending'
        ? 0xf1c40f
        : application.status === 'accepted'
          ? 0x57f287
          : 0xed4245,
    )
    .setTitle('Заявка на смену ника')
    .addFields(
      { name: 'Старый игровой ник', value: escapeMarkdown(application.oldNick), inline: true },
      { name: 'Новый игровой ник', value: escapeMarkdown(application.newNick), inline: true },
      { name: 'Текущий ник в Discord', value: escapeMarkdown(application.currentNick || '—'), inline: true },
      { name: 'Заявитель', value: `<@${application.userId}>`, inline: false },
      { name: 'Статус', value: status, inline: true },
    )
    .setTimestamp(new Date(application.decidedAt ?? application.createdAt))
    .setFooter({ text: `ID: ${application.id}` });
}

export function buildNicknameAdminComponents(application) {
  const pending = application.status === 'pending';
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`nickname:accept:${application.id}`)
        .setLabel('Принять и переименовать')
        .setStyle(ButtonStyle.Success)
        .setDisabled(!pending),
      new ButtonBuilder()
        .setCustomId(`nickname:reject:${application.id}`)
        .setLabel('Отказать')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(!pending),
    ),
  ];
}

export function buildNicknameDm(application) {
  if (application.status === 'accepted') {
    return [
      '✅ Ваш ник на сервере изменён.',
      `Было: **${application.oldNick}**`,
      `Стало: **${application.newNick}**`,
    ].join('\n');
  }
  return [
    '❌ Заявка на смену ника отклонена.',
    `Старый ник: ${application.oldNick}`,
    `Новый ник: ${application.newNick}`,
  ].join('\n');
}
