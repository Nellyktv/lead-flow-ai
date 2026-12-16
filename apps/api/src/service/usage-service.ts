import type { Prisma } from '@prisma/client';
import { DAILY_MESSAGE_LIMIT } from 'shared';

export const consumeDailyMessage = async (
  db: Prisma.TransactionClient,
  clientId: string,
  localDate: Intl.DateTimeFormat,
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
    where: { clientId, day, count: { lt: DAILY_MESSAGE_LIMIT } },
    data: { count: { increment: 1 } },
  });
  return update.count > 0;
};
