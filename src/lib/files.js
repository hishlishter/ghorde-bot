import { AttachmentBuilder } from 'discord.js';
import { MAX_SCREENSHOT_BYTES, MAX_SCREENSHOT_LABEL } from '../content.js';
import { ApplicationError } from './applications.js';

const EXTENSION_BY_TYPE = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function extensionFor(contentType, fallbackName) {
  const byMime = EXTENSION_BY_TYPE[contentType];
  if (byMime) return byMime;
  const match = /\.([a-z0-9]{2,5})$/i.exec(fallbackName ?? '');
  return match ? match[1].toLowerCase() : 'png';
}

export async function downloadScreenshot(screenshot) {
  if (!screenshot?.url) {
    throw new ApplicationError('Скриншот не найден. Вернитесь на третий шаг.', 'NO_SCREENSHOT');
  }
  if (Number(screenshot.size) > MAX_SCREENSHOT_BYTES) {
    throw new ApplicationError(`Скриншот слишком большой. Максимальный размер — ${MAX_SCREENSHOT_LABEL}.`, 'SCREENSHOT_TOO_LARGE');
  }

  let response;
  try {
    response = await fetch(screenshot.url, {
      signal: AbortSignal.timeout(20_000),
      headers: { 'user-agent': 'DiscordApplicationBot/1.0' },
    });
  } catch {
    throw new ApplicationError('Не удалось скачать скриншот. Попробуйте ещё раз.', 'SCREENSHOT_DOWNLOAD_FAILED');
  }

  if (!response.ok) {
    throw new ApplicationError('Не удалось скачать скриншот. Попробуйте ещё раз.', 'SCREENSHOT_DOWNLOAD_FAILED');
  }

  const headerType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const declaredType = String(screenshot.contentType ?? '').toLowerCase();
  const contentType = headerType.startsWith('image/') ? headerType : declaredType;
  if (!contentType.startsWith('image/')) {
    throw new ApplicationError('Скриншот должен быть изображением.', 'INVALID_SCREENSHOT');
  }

  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_SCREENSHOT_BYTES) {
    throw new ApplicationError(`Скриншот слишком большой. Максимальный размер — ${MAX_SCREENSHOT_LABEL}.`, 'SCREENSHOT_TOO_LARGE');
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_SCREENSHOT_BYTES) {
    throw new ApplicationError(`Скриншот слишком большой. Максимальный размер — ${MAX_SCREENSHOT_LABEL}.`, 'SCREENSHOT_TOO_LARGE');
  }
  if (buffer.length === 0) {
    throw new ApplicationError('Скриншот пустой. Прикрепите другое изображение.', 'INVALID_SCREENSHOT');
  }

  return new AttachmentBuilder(buffer, {
    name: `screenshot.${extensionFor(contentType, screenshot.name)}`,
    description: 'Скриншот экрана выбора персонажей',
  });
}

