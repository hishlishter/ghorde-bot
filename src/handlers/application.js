import { randomUUID } from 'node:crypto';
import { ChannelType, MessageFlags } from 'discord.js';
import {
  APPLICATION_STEPS,
  CONTROL_TEXT,
  DRAFT_TTL_MS,
  FORM_VERSION,
  MODAL_ID_PREFIX,
  TEXT_FIELDS,
} from '../content.js';
import { ApplicationError, createBotApplication, formatReapplyDate } from '../lib/applications.js';
import {
  buildApplicationComponents,
  buildApplicationDetailsPayload,
  buildApplicationEmbed,
  buildApplicationStepModal,
  buildContinueComponents,
  buildThreadName,
} from '../lib/discord-ui.js';
import { downloadScreenshot } from '../lib/files.js';
import {
  applyApplicationPermissions,
  removeApplicationPermissions,
} from '../lib/thread-permissions.js';

const MIN_AGE = 13;
const SCREENSHOT_RETRY_CODES = new Set([
  'SCREENSHOT_TOO_LARGE',
  'SCREENSHOT_DOWNLOAD_FAILED',
  'INVALID_SCREENSHOT',
  'NO_SCREENSHOT',
]);

const GUEST_ONLY_TEXT =
  '⚠️ Подать заявку могут только участники с гостевой ролью. Она выдаётся автоматически при входе на сервер — если роли нет, обратитесь к администрации.';

function hasMemberRole(interaction, config) {
  return Boolean(interaction.member?.roles?.cache?.has(config.memberRoleId));
}

function hasGuestAccess(interaction, config) {
  if (!config.guestRoleId) return true;
  return Boolean(
    interaction.member?.roles?.cache?.has(config.guestRoleId) ||
      hasMemberRole(interaction, config),
  );
}

function validateAge(answers) {
  const raw = String(answers.age ?? '').trim();
  if (!/^\d{1,3}$/.test(raw)) return 'Возраст должен быть указан числом.';
  const age = Number(raw);
  if (!Number.isInteger(age) || age < MIN_AGE || age > 120) {
    return `Возраст должен быть от ${MIN_AGE} до 120 лет.`;
  }
  return null;
}

function validateAnswers(answers) {
  for (const field of TEXT_FIELDS) {
    const value = String(answers[field.key] ?? '').trim();
    if (!value) throw new ApplicationError(`Заполните поле «${field.label}».`, 'EMPTY_ANSWER');
    if (field.key !== 'age' && value.length > field.maxLength) {
      throw new ApplicationError(`Поле «${field.label}» слишком длинное.`, 'ANSWER_TOO_LONG');
    }
  }
  const ageError = validateAge(answers);
  if (ageError) throw new ApplicationError(ageError, 'INVALID_AGE');
  if (!answers.consent) {
    throw new ApplicationError('Нужно согласиться с правилами гильдии.', 'NO_CONSENT');
  }
}

function stepNumberFromCustomId(customId) {
  if (!customId.startsWith(MODAL_ID_PREFIX)) return null;
  const value = Number(customId.slice(MODAL_ID_PREFIX.length));
  return Number.isInteger(value) && value >= 1 && value <= APPLICATION_STEPS.length ? value : null;
}

function parseStepValues(interaction, stepNumber) {
  const step = APPLICATION_STEPS[stepNumber - 1];
  const answers = {};
  let screenshot = null;

  for (const field of step.fields) {
    if (field.type === 'text') {
      answers[field.key] = interaction.fields.getTextInputValue(field.key);
    } else if (field.type === 'checkbox') {
      answers[field.key] = interaction.fields.getCheckbox(field.key);
    } else if (field.type === 'file') {
      const attachment = interaction.fields.getUploadedFiles(field.key)?.first();
      if (!attachment) {
        throw new ApplicationError('Прикрепите скриншот выбора персонажей.', 'NO_SCREENSHOT');
      }
      screenshot = {
        url: attachment.url,
        name: attachment.name,
        contentType: attachment.contentType,
        size: attachment.size,
      };
    }
  }

  return { answers, screenshot };
}

async function replyWithContinue(interaction, content, step, label = 'Продолжить') {
  const payload = {
    content,
    components: buildContinueComponents(step, label),
  };
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
  }
}

async function showApplicationStep(interaction, ctx, draft, step) {
  const { config, store, logger } = ctx;
  try {
    await interaction.showModal(
      buildApplicationStepModal(step, { values: draft.answers ?? {} }),
    );
  } catch (error) {
    logger.error({ err: error, step, userId: interaction.user.id }, 'Не удалось открыть шаг анкеты');
    await store.deleteDraft(config.guildId, interaction.user.id).catch(() => {});
    await interaction
      .reply({
        content:
          '⚠️ Не удалось открыть следующий шаг анкеты. Черновик сброшен — нажмите «Заполнить заявку» и начните заново.',
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }
}

export async function handleContinueButton(interaction, ctx) {
  const { config, store } = ctx;
  if (interaction.guildId !== config.guildId) {
    await interaction.reply({
      content: 'Этот бот работает только на одном сервере.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const step = Number(interaction.customId.split(':')[2]);
  if (!Number.isInteger(step) || step < 1 || step > APPLICATION_STEPS.length) {
    await interaction.reply({ content: '⚠️ Неизвестный шаг анкеты.', flags: MessageFlags.Ephemeral });
    return;
  }

  const draft = store.getDraft(config.guildId, interaction.user.id);
  if (!draft) {
    await interaction.reply({
      content: '⚠️ Черновик не найден. Нажмите «Заполнить заявку» в канале «как вступить» заново.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (draft.formVersion !== FORM_VERSION) {
    await store.deleteDraft(config.guildId, interaction.user.id);
    await interaction.reply({
      content: '⚠️ Анкета обновилась. Нажмите «Заполнить заявку» и заполните её заново.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (hasMemberRole(interaction, config)) {
    await interaction.reply({
      content: 'У вас уже есть роль участника — заявка больше не нужна.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!hasGuestAccess(interaction, config)) {
    await interaction.reply({ content: GUEST_ONLY_TEXT, flags: MessageFlags.Ephemeral });
    return;
  }

  const currentStep = Math.min(Math.max(draft.step ?? step, 1), APPLICATION_STEPS.length);
  await showApplicationStep(interaction, ctx, draft, currentStep);
}

export async function handleApplicationButton(interaction, ctx) {
  const { config, store } = ctx;

  if (interaction.guildId !== config.guildId) {
    await interaction.reply({
      content: 'Этот бот работает только на одном сервере.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (interaction.user.bot) {
    await interaction.reply({ content: 'Боты не подают заявки.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (hasMemberRole(interaction, config)) {
    await interaction.reply({
      content: 'У вас уже есть роль участника — заявка больше не нужна.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!hasGuestAccess(interaction, config)) {
    await interaction.reply({ content: GUEST_ONLY_TEXT, flags: MessageFlags.Ephemeral });
    return;
  }
  if (store.findOpenByApplicant(config.guildId, interaction.user.id)) {
    await interaction.reply({
      content: 'У вас уже есть открытая заявка. Дождитесь решения администратора.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const reapplyAvailableAt = store.getReapplyCooldown(config.guildId, interaction.user.id);
  if (reapplyAvailableAt) {
    await interaction.reply({
      content: `⏳ Повторную заявку можно подать после ${formatReapplyDate(
        reapplyAvailableAt,
      )} (МСК).`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  let draft = store.getDraft(config.guildId, interaction.user.id);
  if (draft && draft.formVersion !== FORM_VERSION) {
    await store.deleteDraft(config.guildId, interaction.user.id);
    draft = null;
  }
  if (draft && Date.now() - Date.parse(draft.updatedAt) > DRAFT_TTL_MS) {
    await store.deleteDraft(config.guildId, interaction.user.id);
    draft = null;
  }

  if (!draft) {
    draft = await store.saveDraft({
      guildId: config.guildId,
      userId: interaction.user.id,
      step: 1,
      answers: {},
      screenshot: null,
      formVersion: FORM_VERSION,
    });
  }

  const step = Math.min(Math.max(draft.step ?? 1, 1), APPLICATION_STEPS.length);
  await showApplicationStep(interaction, ctx, draft, step);
}

export async function handleApplicationStep(interaction, ctx) {
  const { config, store } = ctx;
  if (interaction.guildId !== config.guildId) {
    await interaction.reply({
      content: 'Этот бот работает только на одном сервере.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Сразу подтверждаем получение формы, чтобы Discord не отменил её,
  // пока сохраняется черновик и идут запросы к Discord.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const parsedStep = stepNumberFromCustomId(interaction.customId);
  if (!parsedStep) {
    await interaction.editReply({ content: '⚠️ Неизвестный шаг анкеты. Начните заново.' });
    return;
  }
  if (!hasGuestAccess(interaction, config)) {
    await interaction.editReply({ content: GUEST_ONLY_TEXT });
    return;
  }

  const draft = store.getDraft(config.guildId, interaction.user.id);
  if (!draft) {
    await interaction.editReply({
      content: '⚠️ Черновик заявки не найден. Нажмите «Заполнить заявку» заново.',
    });
    return;
  }
  if (draft.formVersion !== FORM_VERSION) {
    await store.deleteDraft(config.guildId, interaction.user.id);
    await interaction.editReply({
      content: '⚠️ Анкета обновилась. Нажмите «Заполнить заявку» и заполните её заново.',
    });
    return;
  }

  const currentStep = Math.min(Math.max(draft.step ?? 1, 1), APPLICATION_STEPS.length);
  if (currentStep !== parsedStep) {
    await replyWithContinue(
      interaction,
      `Анкета уже на шаге ${currentStep}. Продолжите с него.`,
      currentStep,
      'Перейти к шагу',
    );
    return;
  }

  const { answers: stepAnswers, screenshot } = parseStepValues(interaction, parsedStep);
  const answers = { ...(draft.answers ?? {}), ...stepAnswers };

  if (parsedStep === 1) {
    const ageError = validateAge(answers);
    if (ageError) {
      await replyWithContinue(interaction, `⚠️ ${ageError}`, 1, 'Исправить');
      return;
    }
  }

  const screenshotValue = screenshot ?? draft.screenshot ?? null;

  if (parsedStep === APPLICATION_STEPS.length) {
    if (!answers.consent) {
      await replyWithContinue(
        interaction,
        '⚠️ Поставьте галочку согласия с правилами.',
        APPLICATION_STEPS.length,
        'Исправить',
      );
      return;
    }

    await store.saveDraft({
      guildId: config.guildId,
      userId: interaction.user.id,
      step: APPLICATION_STEPS.length,
      answers,
      screenshot: screenshotValue,
      formVersion: FORM_VERSION,
    });

    await finalizeApplication(interaction, ctx, {
      ...draft,
      answers,
      screenshot: screenshotValue,
    });
    return;
  }

  const nextStep = parsedStep + 1;
  await store.saveDraft({
    guildId: config.guildId,
    userId: interaction.user.id,
    step: nextStep,
    answers,
    screenshot: screenshotValue,
    formVersion: FORM_VERSION,
  });

  await replyWithContinue(
    interaction,
    `✅ Шаг ${parsedStep} сохранён. Продолжите заполнение.`,
    nextStep,
    'Продолжить',
  );
}

async function createForumPost(channel, application, config, file, logger) {
  const options = {
    name: buildThreadName(application),
    appliedTags: [config.tagNewId],
    autoArchiveDuration: config.threadAutoArchiveMinutes,
    reason: `Заявка ${application.id}`,
    message: {
      content: CONTROL_TEXT,
      embeds: [buildApplicationEmbed(application, { quorum: config.voteQuorum })],
      components: buildApplicationComponents(application),
      files: file ? [file] : [],
      allowedMentions: { parse: [] },
    },
  };

  try {
    return await channel.threads.create(options);
  } catch (error) {
    if (error?.code !== 50035 || config.threadAutoArchiveMinutes === 1440) throw error;
    logger.warn({ err: error }, 'Не удалось задать срок архивации, пробуем 1 день');
    return channel.threads.create({ ...options, autoArchiveDuration: 1440 });
  }
}

async function finalizeApplication(interaction, ctx, draft) {
  const { config, store, client, logger, refreshPresence } = ctx;
  let application = null;
  let thread = null;
  let persisted = false;

  try {
    validateAnswers(draft.answers);

    const [file, channel] = await Promise.all([
      downloadScreenshot(draft.screenshot),
      Promise.resolve(
        client.channels.cache?.get(config.applicationsChannelId) ??
          client.channels.fetch(config.applicationsChannelId),
      ),
    ]);
    if (channel?.type !== ChannelType.GuildForum) {
      throw new Error('Канал заявок не найден или не является форумом.');
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    application = {
      id,
      guildId: config.guildId,
      channelId: config.applicationsChannelId,
      threadId: null,
      threadName: buildThreadName({
        applicantName: interaction.user.username,
        answers: draft.answers,
      }),
      controlMessageId: null,
      applicantId: interaction.user.id,
      applicantName: interaction.user.username,
      answers: draft.answers,
      consent: Boolean(draft.answers.consent),
      screenshot: {
        name: file.name,
        contentType: draft.screenshot.contentType,
        size: draft.screenshot.size,
      },
      status: 'open',
      votes: {},
      createdAt: now,
      updatedAt: now,
      decidedBy: null,
      decidedAt: null,
    };

    thread = await createForumPost(channel, application, config, file, logger);
    const [starter] = await Promise.all([
      thread.fetchStarterMessage().catch(() => null),
      applyApplicationPermissions(channel, {
        applicantId: application.applicantId,
        guestRoleId: config.guestRoleId,
      }),
      thread.send(buildApplicationDetailsPayload(application)),
    ]);
    const starterId = starter?.id ?? thread.id;

    application = await createBotApplication(store, {
      id,
      guildId: application.guildId,
      channelId: application.channelId,
      threadId: thread.id,
      threadName: application.threadName,
      controlMessageId: starterId,
      applicantId: application.applicantId,
      applicantName: application.applicantName,
      answers: application.answers,
      consent: application.consent,
      screenshot: application.screenshot,
    });
    persisted = true;

    await store.deleteDraft(config.guildId, interaction.user.id);
    void refreshPresence?.();

    logger.info({ applicationId: application.id, applicantId: application.applicantId }, 'Создана новая заявка');

    await interaction.editReply({
      content: `✅ Заявка создана: ${thread.url}\nУчастники могут голосовать, администратор примет решение. Результат придёт в личные сообщения.`,
    });
  } catch (error) {
    if (!persisted && application?.id) {
      await store.removeApplication(application.id).catch(() => {});
    }
    if (thread) {
      const deleted = await thread
        .delete('Не удалось создать заявку')
        .catch(() => null);
      if (!deleted) {
        await thread
          .setArchived(true, 'Не удалось создать заявку')
          .catch(() => {});
        await thread
          .setLocked(true, 'Не удалось создать заявку')
          .catch(() => {});
      }
      await removeApplicationPermissions(
        client,
        {
          id: application?.id ?? 'unknown',
          channelId: config.applicationsChannelId,
          applicantId: application?.applicantId ?? interaction.user.id,
        },
        logger,
      );
    }

    if (error instanceof ApplicationError) {
      if (SCREENSHOT_RETRY_CODES.has(error.code) && !persisted) {
        await store
          .saveDraft({
            guildId: config.guildId,
            userId: interaction.user.id,
            step: 3,
            answers: draft.answers ?? {},
            screenshot: null,
            formVersion: FORM_VERSION,
          })
          .catch(() => {});
        await interaction.editReply({
          content: `⚠️ ${error.message}\n\nЧерновик сохранён. Нажмите кнопку ниже и прикрепите другой скриншот.`,
          components: buildContinueComponents(3, 'Заменить скриншот'),
        });
        return;
      }

      if (['EMPTY_ANSWER', 'INVALID_AGE', 'NO_CONSENT'].includes(error.code)) {
        await store.deleteDraft(config.guildId, interaction.user.id);
        await interaction.editReply({
          content: `⚠️ ${error.message}\n\nЧерновик сброшен — нажмите «Заполнить заявку» и заполните анкету заново.`,
        });
        return;
      }

      if (!persisted) {
        await store.deleteDraft(config.guildId, interaction.user.id).catch(() => {});
        await interaction.editReply({
          content: `⚠️ ${error.message}\n\nЧерновик сброшен — нажмите «Заполнить заявку» и попробуйте снова.`,
        });
        return;
      }

      await interaction.editReply({ content: `⚠️ ${error.message}` });
      return;
    }

    logger.error({ err: error }, 'Ошибка при создании заявки');
    if (!persisted) {
      await store.deleteDraft(config.guildId, interaction.user.id).catch(() => {});
    }
    await interaction.editReply({
      content: persisted
        ? '⚠️ Не удалось завершить создание заявки. Сообщите администратору.'
        : '⚠️ Не удалось создать заявку. Черновик сброшен — нажмите «Заполнить заявку» и попробуйте снова.',
    });
  }
}
