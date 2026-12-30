import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from 'discord.js';

export const KP_CREATE_BUTTON_ID = 'kp:create';
export const KP_LEAVE_BUTTON_ID = 'kp:leave';
export const KP_MY_BUTTON_ID = 'kp:my';
export const KP_ADMIN_BUTTON_ID = 'kp:admin';
export const KP_ADMIN_SELECT_ID = 'kp:admin-select';
export const KP_TRANSFER_PREFIX = 'kp:transfer:';
export const KP_TRANSFER_SELECT_PREFIX = 'kp:transfer-select:';
export const KP_CREATE_MODAL_ID = 'kp:create-modal';
export const KP_EDIT_MODAL_PREFIX = 'kp:edit-modal:';

export function buildKpPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x9b59b6)
    .setTitle('КП')
    .setDescription(
      [
        'Публичный список составов КП.',
        'Создание, редактирование, выход и удаление — в канале «моя-кп».',
      ].join('\n'),
    );
}

export function buildKpPanelComponents() {
  return [];
}

export function buildKpMyPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x9b59b6)
    .setTitle('Моя КП')
    .setDescription(
      [
        'Нажмите кнопку, чтобы открыть личную панель.',
        'Там можно создать КП, отредактировать её, покинуть или удалить.',
      ].join('\n'),
    );
}

export function buildKpMyPanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(KP_MY_BUTTON_ID)
        .setLabel('Открыть мою КП')
        .setEmoji('🛡️')
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function buildKpPersonalCard(group, { isAdmin = false, isOwner = false } = {}) {
  if (!group) {
    const buttons = [
      new ButtonBuilder()
        .setCustomId(KP_CREATE_BUTTON_ID)
        .setLabel('Создать КП')
        .setEmoji('🛡️')
        .setStyle(ButtonStyle.Primary),
    ];
    if (isAdmin) {
      buttons.push(
        new ButtonBuilder()
          .setCustomId(KP_ADMIN_BUTTON_ID)
          .setLabel('Управление КП')
          .setEmoji('🛠️')
          .setStyle(ButtonStyle.Secondary),
      );
    }
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0x9b59b6)
          .setTitle('Моя КП')
          .setDescription('Вы не состоите в КП.'),
      ],
      components: [new ActionRowBuilder().addComponents(...buttons)],
    };
  }

  const buttons = [];
  if (isOwner || isAdmin) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`kp:edit:${group.id}`)
        .setLabel('Редактировать КП')
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${KP_TRANSFER_PREFIX}${group.id}`)
        .setLabel('Передать корону')
        .setEmoji('👑')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`kp:delete:${group.id}`)
        .setLabel('Удалить КП')
        .setEmoji('❌')
        .setStyle(ButtonStyle.Danger),
    );
    if (isAdmin) {
      buttons.push(
        new ButtonBuilder()
          .setCustomId(KP_ADMIN_BUTTON_ID)
          .setLabel('Управление КП')
          .setEmoji('🛠️')
          .setStyle(ButtonStyle.Secondary),
      );
    }
  } else {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(KP_LEAVE_BUTTON_ID)
        .setLabel('Покинуть КП')
        .setEmoji('🚪')
        .setStyle(ButtonStyle.Secondary),
    );
  }

  return {
    embeds: [buildKpEmbed(group)],
    components: [new ActionRowBuilder().addComponents(...buttons)],
  };
}

export function buildKpAdminSelect(groups) {
  const select = new StringSelectMenuBuilder()
    .setCustomId(KP_ADMIN_SELECT_ID)
    .setPlaceholder('Выберите КП')
    .addOptions(
      groups.slice(0, 25).map((group) => ({
        label: group.name.slice(0, 100),
        value: group.id,
        description: `Лидер: ${group.ownerId}`.slice(0, 100),
      })),
    );
  return [new ActionRowBuilder().addComponents(select)];
}

export function buildKpTransferSelect(group, names = {}) {
  const select = new StringSelectMenuBuilder()
    .setCustomId(`${KP_TRANSFER_SELECT_PREFIX}${group.id}`)
    .setPlaceholder('Выберите нового лидера')
    .addOptions(
      group.memberIds.map((id) => ({
        label: (names[id] ?? `@${id}`).slice(0, 100),
        value: id,
        description: 'Передать корону этому участнику',
      })),
    );
  return [new ActionRowBuilder().addComponents(select)];
}


function memberSelect({ customId = 'members', maxValues, defaultUsers = [] } = {}) {
  const select = new UserSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder('Выберите тиммейтов')
    .setMinValues(1)
    .setMaxValues(maxValues)
    .setRequired(true);

  if (defaultUsers.length > 0) select.setDefaultUsers(...defaultUsers);
  return select;
}

function nameInput(value = '') {
  const input = new TextInputBuilder()
    .setCustomId('name')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Например: КП Тоскливости')
    .setMinLength(1)
    .setMaxLength(80)
    .setRequired(true);
  if (value) input.setValue(value);
  return input;
}

export function buildKpCreateModal(maxMembers) {
  return new ModalBuilder()
    .setCustomId(KP_CREATE_MODAL_ID)
    .setTitle('Создать КП')
    .addComponents(
      new LabelBuilder()
        .setLabel('Название КП')
        .setTextInputComponent(nameInput()),
      new LabelBuilder()
        .setLabel('Состав КП')
        .setDescription(`Выберите от 1 до ${maxMembers} тиммейтов. Себя выбирать не нужно.`)
        .setUserSelectMenuComponent(memberSelect({ maxValues: maxMembers })),
    );
}

export function buildKpEditModal(group, maxMembers) {
  return new ModalBuilder()
    .setCustomId(`${KP_EDIT_MODAL_PREFIX}${group.id}`)
    .setTitle('Редактировать КП')
    .addComponents(
      new LabelBuilder()
        .setLabel('Название КП')
        .setTextInputComponent(nameInput(group.name ?? 'КП лидер')),
      new LabelBuilder()
        .setLabel('Состав КП')
        .setDescription(`Выберите от 1 до ${maxMembers} тиммейтов.`)
        .setUserSelectMenuComponent(
          memberSelect({
            maxValues: maxMembers,
            defaultUsers: group.memberIds,
          }),
        ),
    );
}

export function buildKpEmbed(group) {
  const lines = ['**Лидер**', `1. <@${group.ownerId}>`, '', '**Состав:**'];

  if (group.memberIds.length === 0) {
    lines.push('—');
  } else {
    for (const memberId of group.memberIds) {
      lines.push(`${lines.length - 2}. <@${memberId}>`);
    }
  }

  return new EmbedBuilder()
    .setColor(0x9b59b6)
    .setTitle(group.name || 'КП лидер')
    .setDescription(lines.join('\n'));
}

export function buildKpComponents() {
  return [];
}

export function buildKpDeleteConfirm(group) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`kp:delete-confirm:${group.id}`)
        .setLabel('Удалить КП')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`kp:delete-cancel:${group.id}`)
        .setLabel('Отмена')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}
