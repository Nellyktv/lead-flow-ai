import type { Prisma, PrismaClient } from '@prisma/client';

const RETRY_INTERVAL_MS = 60_000;
const RETRY_TIMER_TOLERANCE_MS = 1_000;
const WEBHOOK_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 10;
const BATCH_SIZE = 20;

interface WebhookOptions {
  webhookUrl: string;
  serviceToken: string;
}

export const requeueLead = (
  db: Prisma.TransactionClient,
  leadId: string,
  where: Pick<Prisma.OutboxWhereInput, 'lead' | 'attempts'> = {},
) =>
  db.outbox.updateMany({
    where: { leadId, ...where },
    data: { deliveredAt: null, attempts: 0, nextAttemptAt: new Date() },
  });

const outboxSelect = {
  leadId: true,
  lead: { select: { fields: true, createdAt: true, status: true } },
} satisfies Prisma.OutboxSelect;

type OutboxEntry = Prisma.OutboxGetPayload<{ select: typeof outboxSelect }>;

const sendWebhook = async (
  { leadId, lead: { fields, createdAt, status } }: OutboxEntry,
  { webhookUrl, serviceToken }: WebhookOptions,
) => {
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': leadId,
        'x-service-token': serviceToken,
      },
      body: JSON.stringify({
        event: 'lead.created',
        leadId,
        fields,
        createdAt,
        status,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => undefined);
    return response.ok;
  } catch {
    return false;
  }
};

export const processOutbox = async (
  db: PrismaClient,
  options: WebhookOptions,
  now = new Date(),
) => {
  const due = {
    deliveredAt: null,
    attempts: { lt: MAX_ATTEMPTS },
    nextAttemptAt: { lte: now },
  };
  const entries = await db.outbox.findMany({
    where: { ...due, lead: { isDemo: false } },
    select: outboxSelect,
    orderBy: [{ nextAttemptAt: 'asc' }, { leadId: 'asc' }],
    take: BATCH_SIZE,
  });
  const nextAttemptAt = new Date(
    now.getTime() + RETRY_INTERVAL_MS - RETRY_TIMER_TOLERANCE_MS,
  );
  const results = await Promise.allSettled(
    entries.map(async (entry) => {
      const {
        leadId,
        lead: { status },
      } = entry;
      const current = { leadId, lead: { status, isDemo: false } };
      // The conditional update also protects a claim across API processes.
      const claim = await db.outbox.updateMany({
        where: { ...current, ...due },
        data: { attempts: { increment: 1 }, nextAttemptAt },
      });
      if (!claim.count) return;
      if (await sendWebhook(entry, options)) {
        // Смена статуса сбрасывает попытку. Старый ответ не подтверждает новую отправку.
        const delivered = await db.outbox.updateMany({
          where: {
            ...current,
            deliveredAt: null,
            attempts: { gt: 0 },
            nextAttemptAt,
          },
          data: { deliveredAt: new Date() },
        });
        if (delivered.count) return;
      }
      // Даже при потере ответа таблица могла принять запоздавшую «Новую».
      if (status === 'new') {
        await requeueLead(db, leadId, {
          lead: { isDemo: false, status: { not: status } },
          attempts: { gt: 0 },
        });
      }
    }),
  );
  if (results.some(({ status }) => status === 'rejected'))
    throw new Error('Outbox delivery state update failed');
};

export const startOutbox = (
  db: PrismaClient,
  options: WebhookOptions,
  onError: () => void,
) => {
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    pending ??= processOutbox(db, options)
      .catch(onError)
      .finally(() => {
        pending = undefined;
      });
  }, RETRY_INTERVAL_MS);
  timer.unref();

  return async () => {
    clearInterval(timer);
    await pending;
  };
};
