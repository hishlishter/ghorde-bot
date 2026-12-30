import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  CheckboxBuilder,
  EmbedBuilder,
  FileUploadBuilder,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
} from 'discord.js';
import {
  APPLICATION_SECTIONS,
  APPLICATION_STEPS,
  COLORS,
  CONTROL_TITLE,
  MODAL_ID_PREFIX,
  PANEL_BUTTON_LABEL,
  PANEL_TEXT,
  PANEL_TITLE,
  STATUS_LABELS,
} from '../content.js';
import { getTally } from './applications.js';

function shortId(application) {
  return application.id.slice(0, 8);
}

function timestamp(dateLike) {
  const value = dateLike ? Math.floor(new Date(dateLike).getTime() / 1000) : null;
  return Number.isFinite(value) ? `<t:${value}:f>` : 'неизвестно';
}

function statusColor(status) {
  return COLORS[status] ?? COLORS.closed;
}

function postUrl(application) {
  return `https://discord.com/channels/${application.guildId}/${application.threadId}`;
}

function publicationLine(application) {
  const name = escapeMarkdown(application.threadName);
  return application.threadId ? `[${name}](${postUrl(application)})` : `**${name}**`;
}

function truncate(value, max) {
  const text = String(value ?? '').trim();
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

function displayName(application) {
  return (
    String(application.answers?.characterName ?? '').trim() ||
    String(application.threadName ?? '').trim() ||
    String(application.applicantName ?? '').trim() ||
    'участник'
  );
}

export function buildPanelEmbed() {
  return new EmbedBuilder()
    .setColor(COLORS.brand)
    .setTitle(PANEL_TITLE)
    .setDescription(truncate(PANEL_TEXT, 4096))
    .setFooter({ text: 'Анкета из 4 шагов • скриншот обязателен' });
}

export function buildPanelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('application:open')
        .setLabel(PANEL_BUTTON_LABEL)
        .setEmoji('📝')
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function buildContinueComponents(stepNumber, label = 'Продолжить') {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`application:continue:${stepNumber}`)
        .setLabel(label)
        .setEmoji('➡️')
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function buildApplicationStepModal(stepNumber, { error, values = {} } = {}) {
  const step = APPLICATION_STEPS[stepNumber - 1];
  if (!step) throw new Error(`Неизвестный шаг анкеты: ${stepNumber}`);
  if (step.fields.length > 5) throw new Error('В одном шаге не может быть больше 5 полей.');

  const modal = new ModalBuilder()
    .setCustomId(`${MODAL_ID_PREFIX}${stepNumber}`)
    .setTitle(error ? truncate(`⚠️ ${error}`, 45) : step.title);

  for (const field of step.fields) {
    const label = new LabelBuilder().setLabel(field.label);
    if (field.description) label.setDescription(field.description);

    if (field.type === 'checkbox') {
      label.setCheckboxComponent(
        new CheckboxBuilder().setCustomId(field.key).setDefault(Boolean(values[field.key])),
      );
    } else if (field.type === 'file') {
      label.setFileUploadComponent(
        new FileUploadBuilder()
          .setCustomId(field.key)
          .setMinValues(field.minValues ?? 1)
          .setMaxValues(field.maxValues ?? 1)
          .setRequired(true)
          .setFileTypes(...(field.fileTypes ?? ['image'])),
      );
    } else {
      const input = new TextInputBuilder()
        .setCustomId(field.key)
        .setStyle(field.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(field.maxLength);

      if (field.placeholder) input.setPlaceholder(field.placeholder);
      if (values[field.key] !== undefined && values[field.key] !== null) {
        input.setValue(String(values[field.key]).slice(0, field.maxLength));
      }
      label.setTextInputComponent(input);
    }

    modal.addLabelComponents(label);
  }

  return modal;
}

function answerValue(field, value) {
  const text = String(value ?? '').trim();
  if (!text) return '—';

  if (field.key === 'pve' || field.key === 'pvp') {
    const url = text.match(/https?:\/\/[^\s<>]+/i)?.[0];
    if (url) {
      return `[Открыть ${field.key === 'pve' ? 'PvE' : 'PvP'}](${url})`;
    }
  }

  return text;
}

export function buildApplicationDetailEmbeds(application) {
  const embed = new EmbedBuilder()
    .setColor(COLORS.info)
    .setTitle('Анкета');

  for (const section of APPLICATION_SECTIONS) {
    const lines = section.fields.map(
      (field) =>
        `**${field.label}:** ${answerValue(field, application.answers?.[field.key])}`,
    );
    embed.addFields({
      name: section.title,
      value: truncate(lines.join('\n'), 1024),
    });
  }

  return [embed];
}

export function buildApplicationDetailsPayload(application) {
  return {
    embeds: buildApplicationDetailEmbeds(application),
    allowedMentions: { parse: [] },
  };
}

export function buildThreadName(application) {
  const answers = application.answers ?? {};
  const parts = [answers.characterName, answers.characterClass, answers.characterLevel]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean);

  const raw = parts.length === 3
    ? `${parts[0]} — ${parts[1]} — ${parts[2]}`
    : `Заявка • ${application.applicantName ?? 'участник'}`;

  return raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

export function buildApplicationEmbed(application, { quorum = 0, includeScreenshot = true } = {}) {
  const tally = getTally(application, quorum);
  const embed = new EmbedBuilder()
    .setColor(statusColor(application.status))
    .setTitle(CONTROL_TITLE)
    .setDescription(
      [
        `**Заявитель:** <@${application.applicantId}>`,
        `**Публикация:** ${publicationLine(application)}`,
        `**Создана:** ${timestamp(application.createdAt)}`,
      ].join('\n'),
    )
    .setFooter({ text: `ID заявки: ${shortId(application)}` })
    .setTimestamp(new Date(application.updatedAt ?? application.createdAt));

  embed.addFields(
    {
      name: 'Голоса',
      value: [
        `✅ За: **${tally.for}**`,
        `❌ Против: **${tally.against}**`,
        `➖ Нейтрален: **${tally.neutral}**`,
      ].join('\n'),
      inline: true,
    },
    {
      name: 'Кворум',
      value:
        quorum > 0
          ? `${tally.total} / ${quorum}${tally.quorumReached ? ' ✅' : ' ⏳'}`
          : 'не задан',
      inline: true,
    },
    { name: 'Статус', value: STATUS_LABELS[application.status] ?? application.status, inline: true },
    { name: 'Согласие', value: application.consent ? '✅ Да' : '—', inline: true },
  );

  if (application.status !== 'open' && application.decidedAt) {
    embed.addFields({
      name: 'Решение',
      value: `${STATUS_LABELS[application.status] ?? application.status}\n${timestamp(application.decidedAt)}`,
    });
  }

  if (includeScreenshot && application.screenshot?.name) {
    embed.setImage(`attachment://${application.screenshot.name}`);
  }

  return embed;
}

export function buildApplicationComponents(application) {
  const isOpen = application.status === 'open';

  const voteRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`vote:for:${application.id}`)
      .setLabel('За')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!isOpen),
    new ButtonBuilder()
      .setCustomId(`vote:against:${application.id}`)
      .setLabel('Против')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!isOpen),
    new ButtonBuilder()
      .setCustomId(`vote:neutral:${application.id}`)
      .setLabel('Нейтрален')
      .setEmoji('➖')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!isOpen),
  );

  const reviewRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`review:accept:${application.id}`)
      .setLabel('Принять')
      .setEmoji('🟢')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!isOpen),
    new ButtonBuilder()
      .setCustomId(`review:reject:${application.id}`)
      .setLabel('Отклонить')
      .setEmoji('🔴')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!isOpen),
  );

  return [voteRow, reviewRow];
}

export function buildReviewConfirmation(application, action, { memberRoleId } = {}) {
  const name = escapeMarkdown(application.threadName);
  const nick = String(application.answers?.characterName ?? '').trim();
  const nicknameText = nick ? `, а ник сменится на «${escapeMarkdown(nick)}»` : '';
  const common = {
    accept: {
      color: COLORS.accepted,
      title: 'Подтвердить приём?',
      description: `Заявка **${name}** будет принята. Пользователь <@${application.applicantId}> получит роль <@&${memberRoleId}>${nicknameText}, тег сменится на «Принят», публикация закроется.`,
      confirmLabel: 'Выдать роль и закрыть',
      style: ButtonStyle.Success,
    },
    reject: {
      color: COLORS.rejected,
      title: 'Подтвердить отказ?',
      description: `Заявка **${name}** будет отклонена, тег сменится на «Отказано», публикация закроется. Роль не выдаётся.`,
      confirmLabel: 'Отклонить и закрыть',
      style: ButtonStyle.Danger,
    },
  }[action];

  if (!common) throw new Error(`Неизвестное действие: ${action}`);

  return {
    embed: new EmbedBuilder()
      .setColor(common.color)
      .setTitle(common.title)
      .setDescription(`${common.description}\n\nЗаявитель получит уведомление в личные сообщения.`)
      .setFooter({ text: `Заявка ${shortId(application)}` }),
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`review:do:${action}:${application.id}`)
          .setLabel(common.confirmLabel)
          .setStyle(common.style),
        new ButtonBuilder().setCustomId('review:cancel').setLabel('Отмена').setStyle(ButtonStyle.Secondary),
      ),
    ],
  };
}

export function buildDecisionNotice(application) {
  const accepted = application.status === 'accepted';

  return new EmbedBuilder()
    .setColor(statusColor(application.status))
    .setTitle(accepted ? '✅ Заявка принята' : '❌ Заявка отклонена')
    .setDescription(
      accepted
        ? 'Роль участника выдана, заявка закрыта.'
        : 'Заявка отклонена, роль не выдана.',
    )
    .setTimestamp(new Date(application.decidedAt ?? Date.now()));
}

export function buildDecisionLogEmbed(application, { adminId, roleId } = {}) {
  return new EmbedBuilder()
    .setColor(statusColor(application.status))
    .setTitle('Решение по заявке')
    .addFields(
      { name: 'Заявитель', value: `<@${application.applicantId}>`, inline: true },
      { name: 'Публикация', value: publicationLine(application) },
      { name: 'Статус', value: STATUS_LABELS[application.status] ?? application.status, inline: true },
      { name: 'Администратор', value: `<@${adminId}>`, inline: true },
    )
    .setFooter({ text: roleId ? `Роль: ${roleId}` : 'Роль не выдавалась' })
    .setTimestamp(new Date(application.decidedAt ?? Date.now()));
}
