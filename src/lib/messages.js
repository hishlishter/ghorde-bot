import {
  buildApplicationComponents,
  buildApplicationEmbed,
  buildDecisionNotice,
} from './discord-ui.js';

function getCachedChannel(client, channelId) {
  return client.channels.cache?.get(channelId) ?? client.channels.fetch(channelId);
}

function getCachedUser(client, userId) {
  return client.users.cache?.get(userId) ?? client.users.fetch(userId);
}

async function editMessageById(channel, messageId, payload) {
  if (typeof channel.messages?.edit === 'function') {
    await channel.messages.edit(messageId, payload);
    return;
  }
  const message = await channel.messages.fetch(messageId);
  await message.edit(payload);
}

/**
 * Обновляет служебное сообщение с голосованием.
 */
export async function refreshApplicationMessage(
  client,
  application,
  quorum,
  logger,
  threadOverride = null,
) {
  try {
    const thread = threadOverride ?? (await getCachedChannel(client, application.threadId));
    if (!thread?.isThread()) return false;
    await editMessageById(thread, application.controlMessageId, {
      embeds: [buildApplicationEmbed(application, { quorum, includeScreenshot: false })],
      components: buildApplicationComponents(application),
      allowedMentions: { parse: [] },
    });
    return true;
  } catch (error) {
    logger?.warn?.(
      { err: error, applicationId: application.id },
      'Не удалось обновить сообщение с голосованием',
    );
    return false;
  }
}

/**
 * Публикует итог, блокирует и архивирует публикацию.
 */
export async function closeApplicationThread(
  client,
  application,
  logger,
  { quorum = 0, thread: threadOverride = null } = {},
) {
  const warnings = [];
  let thread = threadOverride;

  if (!thread) {
    try {
      thread = await getCachedChannel(client, application.threadId);
    } catch (error) {
      logger?.warn?.({ err: error, applicationId: application.id }, 'Публикация заявки недоступна');
    }
  }

  if (!thread?.isThread()) {
    return ['Публикация уже удалена или недоступна.'];
  }

  let noticeError = null;
  const [refreshed] = await Promise.all([
    refreshApplicationMessage(client, application, quorum, logger, thread),
    thread
      .send({
        embeds: [buildDecisionNotice(application)],
        allowedMentions: { parse: [] },
      })
      .catch((error) => {
        noticeError = error;
      }),
  ]);

  if (noticeError) {
    logger?.warn?.(
      { err: noticeError, applicationId: application.id },
      'Не удалось отправить итог в публикацию',
    );
    warnings.push('Не удалось отправить итоговое сообщение.');
  }
  if (!refreshed) warnings.push('Не удалось обновить сообщение с голосованием.');

  const [lockResult, archiveResult] = await Promise.all([
    thread.setLocked(true, 'Заявка закрыта').then(
      () => null,
      (error) => error,
    ),
    thread.setArchived(true, 'Заявка закрыта').then(
      () => null,
      (error) => error,
    ),
  ]);
  if (lockResult) {
    logger?.warn?.(
      { err: lockResult, applicationId: application.id },
      'Не удалось заблокировать публикацию',
    );
    warnings.push('Не удалось заблокировать публикацию.');
  }
  if (archiveResult) {
    logger?.warn?.(
      { err: archiveResult, applicationId: application.id },
      'Не удалось архивировать публикацию',
    );
    warnings.push('Не удалось архивировать публикацию.');
  }

  return warnings;
}

export async function notifyApplicant(client, application, content, logger) {
  try {
    const user = await getCachedUser(client, application.applicantId);
    await user.send({ content, allowedMentions: { parse: [] } });
    return true;
  } catch (error) {
    logger?.warn?.(
      { err: error, applicationId: application.id },
      'Не удалось отправить личное сообщение заявителю',
    );
    return false;
  }
}
