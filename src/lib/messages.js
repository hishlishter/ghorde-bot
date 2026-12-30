import {
  buildApplicationComponents,
  buildApplicationEmbed,
  buildDecisionNotice,
} from './discord-ui.js';

/**
 * Обновляет служебное сообщение с голосованием.
 */
export async function refreshApplicationMessage(client, application, quorum, logger) {
  try {
    const thread = await client.channels.fetch(application.threadId);
    if (!thread?.isThread()) return false;
    const message = await thread.messages.fetch(application.controlMessageId);
    await message.edit({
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
export async function closeApplicationThread(client, application, logger, { quorum = 0 } = {}) {
  const warnings = [];
  let thread = null;

  try {
    thread = await client.channels.fetch(application.threadId);
  } catch (error) {
    logger?.warn?.({ err: error, applicationId: application.id }, 'Публикация заявки недоступна');
  }

  if (!thread?.isThread()) {
    return ['Публикация уже удалена или недоступна.'];
  }

  try {
    await thread.send({
      embeds: [buildDecisionNotice(application)],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger?.warn?.({ err: error, applicationId: application.id }, 'Не удалось отправить итог в публикацию');
    warnings.push('Не удалось отправить итоговое сообщение.');
  }

  const refreshed = await refreshApplicationMessage(client, application, quorum, logger);
  if (!refreshed) warnings.push('Не удалось обновить сообщение с голосованием.');

  try {
    await thread.setLocked(true, 'Заявка закрыта');
  } catch (error) {
    logger?.warn?.({ err: error, applicationId: application.id }, 'Не удалось заблокировать публикацию');
    warnings.push('Не удалось заблокировать публикацию.');
  }

  try {
    await thread.setArchived(true, 'Заявка закрыта');
  } catch (error) {
    logger?.warn?.({ err: error, applicationId: application.id }, 'Не удалось архивировать публикацию');
    warnings.push('Не удалось архивировать публикацию.');
  }

  return warnings;
}

export async function notifyApplicant(client, application, content, logger) {
  try {
    const user = await client.users.fetch(application.applicantId);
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
