const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Читает .txt/.html/.htm вложение сообщения и возвращает его текст,
 * если внутри есть HTML-таблица.
 */
export async function readTextAttachment(message, logger) {
  const attachments = [...message.attachments.values()].filter((attachment) => {
    const name = String(attachment.name ?? '').toLowerCase();
    const type = String(attachment.contentType ?? '').toLowerCase();
    return /\.(txt|html?)$/.test(name) || type.startsWith('text/');
  });

  for (const attachment of attachments) {
    if (attachment.size > MAX_TEXT_FILE_BYTES) {
      logger?.warn?.(
        { messageId: message.id, attachment: attachment.name, size: attachment.size },
        'Текстовый файл слишком большой',
      );
      continue;
    }

    try {
      const response = await fetch(attachment.url, {
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) continue;
      const text = await response.text();
      if (/<(table|tr|td|th)[\s>]/i.test(text)) return text;
    } catch (error) {
      logger?.warn?.(
        { err: error, messageId: message.id, attachment: attachment.name },
        'Не удалось прочитать текстовый файл',
      );
    }
  }

  return null;
}
