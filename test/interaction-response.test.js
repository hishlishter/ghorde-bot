import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { ApplicationError } from '../src/lib/applications.js';
import { AuctionError, RchdError } from '../src/lib/errors.js';
import {
  isExpiredInteractionError,
  replyStaleInteraction,
  reportInteractionFailure,
  respondToInteraction,
  toUserErrorMessage,
} from '../src/lib/interaction-response.js';

function createLogger() {
  const entries = { info: [], warn: [], error: [] };
  return {
    entries,
    info(meta, message) {
      entries.info.push({ meta, message });
    },
    warn(meta, message) {
      entries.warn.push({ meta, message });
    },
    error(meta, message) {
      entries.error.push({ meta, message });
    },
  };
}

function createInteraction({
  deferred = false,
  replied = false,
  repliable = true,
  methods = {},
} = {}) {
  const calls = [];
  const interaction = {
    customId: 'test:action',
    user: { id: 'user-1' },
    deferred,
    replied,
    calls,
    isRepliable: () => repliable,
  };
  for (const name of ['reply', 'editReply', 'followUp']) {
    interaction[name] = async (payload) => {
      calls.push({ name, payload });
      if (methods[name]) return methods[name](payload);
    };
  }
  return interaction;
}

test('interaction-response: распознаёт просроченный interaction и понятные ошибки', () => {
  assert.equal(isExpiredInteractionError({ code: 10062 }), true);
  assert.equal(isExpiredInteractionError({ code: 40060 }), true);
  assert.equal(isExpiredInteractionError({ code: 50013 }), false);
  assert.equal(isExpiredInteractionError(null), false);

  assert.equal(toUserErrorMessage(new ApplicationError('Нет черновика', 'X')), '⚠️ Нет черновика');
  assert.equal(toUserErrorMessage(new AuctionError('Ставка мала')), '⚠️ Ставка мала');
  assert.equal(toUserErrorMessage(new RchdError('Закрыто')), '⚠️ Закрыто');
  assert.equal(
    toUserErrorMessage(new Error('boom')),
    '⚠️ Произошла внутренняя ошибка. Попробуйте позже.',
  );
});

test('interaction-response: не отвечает повторно на просроченный interaction (10062)', async () => {
  const logger = createLogger();
  const interaction = createInteraction();
  const error = Object.assign(new Error('Unknown interaction'), { code: 10062 });

  const handled = await reportInteractionFailure(error, interaction, logger);

  assert.equal(handled, false);
  assert.deepEqual(interaction.calls, []);
  assert.equal(logger.entries.error.length, 0);
  assert.equal(logger.entries.warn.length, 1);
  assert.equal(logger.entries.warn[0].message, 'Взаимодействие истекло до ответа бота');
});

test('interaction-response: сообщает об ошибке через reply / editReply / followUp', async () => {
  const logger = createLogger();

  const fresh = createInteraction();
  assert.equal(await reportInteractionFailure(new Error('boom'), fresh, logger), true);
  assert.equal(fresh.calls.length, 1);
  assert.equal(fresh.calls[0].name, 'reply');
  assert.equal(fresh.calls[0].payload.content, '⚠️ Произошла внутренняя ошибка. Попробуйте позже.');
  assert.equal(fresh.calls[0].payload.flags, MessageFlags.Ephemeral);

  const deferredInteraction = createInteraction({ deferred: true });
  assert.equal(
    await reportInteractionFailure(new ApplicationError('Текст ошибки'), deferredInteraction, logger),
    true,
  );
  assert.equal(deferredInteraction.calls.length, 1);
  assert.equal(deferredInteraction.calls[0].name, 'editReply');
  assert.equal(deferredInteraction.calls[0].payload.content, '⚠️ Текст ошибки');

  const repliedInteraction = createInteraction({ replied: true });
  assert.equal(await reportInteractionFailure(new Error('boom'), repliedInteraction, logger), true);
  assert.equal(repliedInteraction.calls.length, 1);
  assert.equal(repliedInteraction.calls[0].name, 'followUp');
  assert.equal(repliedInteraction.calls[0].payload.flags, MessageFlags.Ephemeral);
  assert.equal(logger.entries.error.length, 3);
});

test('interaction-response: если сообщение об ошибке тоже не дошло, не падает', async () => {
  const logger = createLogger();

  const expired = createInteraction({
    methods: {
      reply: () => {
        throw Object.assign(new Error('Unknown interaction'), { code: 10062 });
      },
    },
  });
  assert.equal(await reportInteractionFailure(new Error('boom'), expired, logger), false);
  assert.equal(logger.entries.warn.at(-1).message, 'Взаимодействие истекло до ответа бота');

  const broken = createInteraction({
    methods: {
      reply: () => {
        throw new Error('network');
      },
    },
  });
  assert.equal(await reportInteractionFailure(new Error('boom'), broken, logger), false);
  assert.equal(logger.entries.warn.at(-1).message, 'Не удалось сообщить об ошибке пользователю');
});

test('interaction-response: respondToInteraction и заглушка для устаревших кнопок', async () => {
  const logger = createLogger();

  const fresh = createInteraction();
  await respondToInteraction(fresh, { content: 'Привет' }, logger);
  assert.equal(fresh.calls[0].name, 'reply');
  assert.equal(fresh.calls[0].payload.flags, MessageFlags.Ephemeral);

  const deferredInteraction = createInteraction({ deferred: true });
  await respondToInteraction(deferredInteraction, { content: 'Привет' }, logger);
  assert.equal(deferredInteraction.calls[0].name, 'editReply');

  const repliedInteraction = createInteraction({ replied: true });
  await respondToInteraction(repliedInteraction, { content: 'Привет' }, logger);
  assert.equal(repliedInteraction.calls[0].name, 'followUp');

  const stale = createInteraction();
  await replyStaleInteraction(stale, logger);
  assert.equal(stale.calls.length, 1);
  assert.match(stale.calls[0].payload.content, /устарело/);
  assert.equal(stale.calls[0].payload.flags, MessageFlags.Ephemeral);

  const notRepliable = createInteraction({ repliable: false });
  await replyStaleInteraction(notRepliable, logger);
  assert.equal(notRepliable.calls.length, 0);

  const staleExpired = createInteraction({
    methods: {
      reply: () => {
        throw Object.assign(new Error('Unknown interaction'), { code: 10062 });
      },
    },
  });
  const result = await respondToInteraction(staleExpired, { content: 'Привет' }, logger);
  assert.equal(result, null);
  assert.equal(logger.entries.warn.at(-1).message, 'Взаимодействие истекло до ответа бота');
});
