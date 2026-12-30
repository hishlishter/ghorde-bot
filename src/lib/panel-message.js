/**
 * Обновляет существующее сообщение панели или отправляет новое.
 *
 * Новое сообщение отправляется только если старого действительно уже нет
 * (Discord вернул 10008 Unknown Message). При сетевом таймауте или другой
 * ошибке исключение пробрасывается: старая панель остаётся рабочей,
 * а дубль в канале не появляется.
 */
export async function upsertChannelMessage(channel, existingMessageId, payload) {
  if (existingMessageId) {
    try {
      const message = await channel.messages.fetch(existingMessageId);
      await message.edit(payload);
      return message;
    } catch (error) {
      if (Number(error?.code) !== 10008) throw error;
    }
  }
  return channel.send(payload);
}
