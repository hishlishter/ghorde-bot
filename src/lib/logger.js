function serialize(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const parts = [];
  for (const [key, value] of Object.entries(meta)) {
    if (key === 'err' && value instanceof Error) {
      parts.push(`err=${value.stack ?? value.message}`);
    } else if (value instanceof Error) {
      parts.push(`${key}=${value.stack ?? value.message}`);
    } else {
      try {
        parts.push(`${key}=${JSON.stringify(value)}`);
      } catch {
        parts.push(`${key}=[unserializable]`);
      }
    }
  }
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

function write(level, meta, message) {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${message}${serialize(meta)}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  info(meta, message) {
    write('info', meta, message);
  },
  warn(meta, message) {
    write('warn', meta, message);
  },
  error(meta, message) {
    write('error', meta, message);
  },
};
