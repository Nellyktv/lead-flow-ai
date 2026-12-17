import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { BotStartResult } from 'shared';
import { hashSecret } from '../utils/compare-secret.js';

export const TRIAL_TTL_SECONDS = 24 * 60 * 60;
export const TRIAL_PREFIX = 'trial_';
const MINUTE_MS = 60_000;
const MAX_TRIALS_PER_MINUTE = 60;
const MAX_TRIALS_PER_IP = 5;
const SHADOW_PREFIX = 'lead-flow:trial:';
const INVALID = { ok: false, reason: 'invalid' } as const;

export const trialId = (code: string) => hashSecret(code).toString('hex');

export const createTrialLimiter = () => {
  const requestsByIp = new Map<string, number>();
  let windowStart = Date.now();
  let requests = 0;

  return (ip: string) => {
    const now = Date.now();
    if (now - windowStart >= MINUTE_MS) {
      windowStart = now;
      requestsByIp.clear();
      requests = 0;
    }
    const count = requestsByIp.get(ip) ?? 0;
    if (count >= MAX_TRIALS_PER_IP || requests >= MAX_TRIALS_PER_MINUTE)
      return false;
    requestsByIp.set(ip, count + 1);
    requests++;
    return true;
  };
};

export const issueTrial = async (db: PrismaClient) => {
  const code = TRIAL_PREFIX + randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + TRIAL_TTL_SECONDS * 1000);
  await db.demoTrial.create({ data: { id: trialId(code), expiresAt } });
  return { code, expiresAt };
};

export const activateTrial = (
  db: PrismaClient,
  telegramId: string,
  code: string,
  updateId?: number,
): Promise<BotStartResult> =>
  db.$transaction(async (tx) => {
    const id = trialId(code);
    // Блокируем строку и проверяем условие повторно после конкурирующего /start.
    const claimed = await tx.demoTrial.updateMany({
      where: { id, clientId: null, expiresAt: { gt: new Date() } },
      data: { activeFor: null },
    });
    if (!claimed.count) {
      if (updateId === undefined) return INVALID;
      const duplicate = await tx.demoTrial.findFirst({
        where: {
          id,
          account: { telegramId },
          activationUpdateId: BigInt(updateId),
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      return duplicate ? { ok: true, trial: true } : INVALID;
    }
    const account = await tx.client.upsert({
      where: { telegramId },
      create: { telegramId, trialMode: true },
      update: { trialMode: true },
      select: { id: true },
    });
    await tx.demoTrial.updateMany({
      where: { activeFor: account.id },
      data: { activeFor: null },
    });
    // Отдельный клиент изолирует переписку и заявку от рабочего диалога.
    const shadow = await tx.client.create({
      data: { telegramId: SHADOW_PREFIX + id },
      select: { id: true },
    });
    await tx.demoTrial.update({
      where: { id },
      data: {
        activeFor: account.id,
        clientId: shadow.id,
        activationUpdateId: updateId === undefined ? null : BigInt(updateId),
      },
    });
    return { ok: true, trial: true };
  });

export const purgeExpiredTrials = (db: PrismaClient, ids?: string[]) =>
  db.$transaction(async (tx) => {
    const where = {
      expiresAt: { lte: new Date() },
      ...(ids ? { id: { in: ids } } : {}),
    };
    const expired = await tx.demoTrial.findMany({
      where,
      select: { id: true, clientId: true },
    });
    if (!expired.length) return;
    const clientIds = expired.flatMap(({ clientId }) =>
      clientId ? [clientId] : [],
    );
    const client = {
      id: { in: clientIds },
      telegramId: { startsWith: SHADOW_PREFIX },
      trial: { is: where },
    };
    if (clientIds.length) {
      const conversation = { client };
      await tx.message.deleteMany({ where: { conversation } });
      await tx.lead.deleteMany({ where: { conversation, isDemo: true } });
      await tx.conversation.deleteMany({ where: { client, lead: null } });
    }
    await tx.demoTrial.deleteMany({
      where: {
        id: { in: expired.map(({ id }) => id) },
        expiresAt: where.expiresAt,
      },
    });
    if (clientIds.length)
      await tx.client.deleteMany({
        where: { ...client, trial: null, conversations: { none: {} } },
      });
  });

export const startTrialCleanup = (db: PrismaClient, onError: () => void) => {
  let pending: Promise<void> | undefined;
  const cleanup = () => {
    pending ??= purgeExpiredTrials(db)
      .catch(onError)
      .finally(() => {
        pending = undefined;
      });
  };
  cleanup();
  const timer = setInterval(cleanup, MINUTE_MS).unref();

  return async () => {
    clearInterval(timer);
    await pending;
  };
};
