import type { Prisma } from '@prisma/client';
import { DAILY_MESSAGE_LIMIT } from 'shared';

// Общий потолок на всех клиентов: вход в бот открыт, а запросы к модели платные.
export const DAILY_MODEL_LIMIT = 200;
// У клиентов Telegram ID числовой, поэтому служебная запись с ними не совпадёт.
const MODEL_USAGE_ID = 'lead-flow:model-usage';

export const consumeDailyMessage = async (
  db: Prisma.TransactionClient,
  clientId: string,
  localDate: Intl.DateTimeFormat,
  limit = DAILY_MESSAGE_LIMIT,
) => {
  const {
    year,
    month,
    day: dayOfMonth,
  } = Object.fromEntries(
    localDate.formatToParts(new Date()).map(({ type, value }) => [type, value]),
  );
  const day = new Date(`${year}-${month}-${dayOfMonth}T00:00:00.000Z`);
  await db.dailyUsage.createMany({
    data: { clientId, day },
    skipDuplicates: true,
  });
  const update = await db.dailyUsage.updateMany({
    where: { clientId, day, count: { lt: limit } },
    data: { count: { increment: 1 } },
  });
  return update.count > 0;
};

export const consumeModelRequest = async (
  db: Prisma.TransactionClient,
  localDate: Intl.DateTimeFormat,
) => {
  const { id } = await db.client.upsert({
    where: { telegramId: MODEL_USAGE_ID },
    create: { telegramId: MODEL_USAGE_ID },
    // Непустое обновление: так Prisma делает upsert одним запросом, без гонки.
    update: { telegramId: MODEL_USAGE_ID },
  });
  return consumeDailyMessage(db, id, localDate, DAILY_MODEL_LIMIT);
};
