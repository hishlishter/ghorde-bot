export class ApplicationError extends Error {
  constructor(message, code = 'APPLICATION_ERROR') {
    super(message);
    this.name = 'ApplicationError';
    this.code = code;
  }
}

/**
 * Создаёт заявку после заполнения анкеты.
 */
export function formatReapplyDate(availableAt) {
  return new Date(availableAt).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    dateStyle: 'long',
    timeStyle: 'short',
  });
}

function cooldownMessage(availableAt) {
  return `Повторную заявку можно подать после ${formatReapplyDate(availableAt)} (МСК).`;
}

export async function createBotApplication(  store,
  {
    id,
    guildId,
    channelId,
    threadId,
    threadName,
    controlMessageId,
    applicantId,
    applicantName,
    answers,
    consent,
    screenshot,
  },
) {
  try {
    return await store.createApplication({
      id,
      guildId,
      channelId,
      threadId,
      threadName,
      controlMessageId,
      applicantId,
      applicantName,
      answers,
      consent,
      screenshot,
    });
  } catch (error) {
    if (error.code === 'OPEN_EXISTS') {
      throw new ApplicationError(
        'У вас уже есть открытая заявка. Дождитесь решения по ней.',
        'OPEN_EXISTS',
      );
    }
    if (error.code === 'DUPLICATE_THREAD') {
      throw new ApplicationError('Эта заявка уже зарегистрирована.', 'DUPLICATE_THREAD');
    }
    if (error.code === 'REAPPLY_COOLDOWN') {
      throw new ApplicationError(cooldownMessage(error.availableAt), 'REAPPLY_COOLDOWN');
    }
    throw error;
  }
}

/**
 * Ставит или меняет голос. Один участник — один голос.
 * @returns {Promise<{application: object, changed: boolean, previous: string|null}>}
 */
export async function castVote(store, { applicationId, userId, choice }) {
  if (choice !== 'for' && choice !== 'against' && choice !== 'neutral') {
    throw new ApplicationError('Неизвестный вариант голоса.', 'INVALID_VOTE');
  }

  try {
    const { application, meta } = await store.updateApplication(applicationId, (draft) => {
      if (draft.status !== 'open') {
        throw new ApplicationError('Голосование по этой заявке уже закрыто.', 'CLOSED');
      }
      if (draft.applicantId === userId) {
        throw new ApplicationError('Нельзя голосовать за собственную заявку.', 'SELF_VOTE');
      }

      const previous = draft.votes[userId] ?? null;
      if (previous === choice) {
        return { changed: false, previous };
      }

      draft.votes[userId] = choice;
      draft.updatedAt = new Date().toISOString();
      return { changed: true, previous };
    });

    return {
      application,
      changed: Boolean(meta?.changed),
      previous: meta?.previous ?? null,
    };
  } catch (error) {
    if (error.code === 'NOT_FOUND') {
      throw new ApplicationError('Заявка не найдена.', 'NOT_FOUND');
    }
    throw error;
  }
}

/**
 * Фиксирует окончательное решение администратора.
 * @param {'accepted'|'rejected'} decision
 */
export async function decideApplication(store, { applicationId, adminId, decision }) {
  if (!['accepted', 'rejected'].includes(decision)) {
    throw new ApplicationError('Неизвестное решение по заявке.', 'INVALID_DECISION');
  }

  try {
    const { application } = await store.updateApplication(applicationId, (draft) => {
      if (draft.status !== 'open') {
        throw new ApplicationError('Заявка уже закрыта другим администратором.', 'CLOSED');
      }

      draft.status = decision;
      draft.decidedBy = adminId;
      draft.decidedAt = new Date().toISOString();
      draft.updatedAt = draft.decidedAt;
      return { changed: true };
    });

    return application;
  } catch (error) {
    if (error.code === 'NOT_FOUND') {
      throw new ApplicationError('Заявка не найдена.', 'NOT_FOUND');
    }
    throw error;
  }
}

/**
 * @returns {{for: number, against: number, neutral: number, total: number, quorumReached: boolean, quorum: number}}
 */
export function getTally(application, quorum = 0) {
  let forCount = 0;
  let againstCount = 0;
  let neutralCount = 0;

  for (const vote of Object.values(application.votes ?? {})) {
    if (vote === 'for') forCount += 1;
    if (vote === 'against') againstCount += 1;
    if (vote === 'neutral') neutralCount += 1;
  }

  const total = forCount + againstCount + neutralCount;
  return {
    for: forCount,
    against: againstCount,
    neutral: neutralCount,
    total,
    quorum,
    quorumReached: quorum === 0 || total >= quorum,
  };
}
