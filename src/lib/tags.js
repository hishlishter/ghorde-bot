/**
 * Устанавливает единственный тег заявки.
 * Если тег не удалось сменить, решение по заявке всё равно остаётся в силе.
 */
export async function setApplicationTag(thread, tagId, logger, reason) {
  try {
    await thread.setAppliedTags([tagId], reason);
    return true;
  } catch (error) {
    logger?.warn?.({ err: error, threadId: thread.id, tagId }, 'Не удалось сменить тег заявки');
    return false;
  }
}
