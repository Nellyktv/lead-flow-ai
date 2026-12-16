import type { Prisma, PrismaClient } from '@prisma/client';
import {
  getLocalDayBounds,
  getLocalWeekDays,
  leadFieldsSchema,
  type BusinessConfig,
  type PanelRole,
  type PanelWeekStats,
} from 'shared';
import { visibleLeads } from './panel-leads-service.js';

const serviceFieldsSchema = leadFieldsSchema.pick({ service: true }).loose();

export const getDailyStats = async (
  db: PrismaClient,
  config: BusinessConfig,
  date: string,
) => {
  const { start, end } = getLocalDayBounds(date, config.workingHours.timezone);
  const leads = await db.lead.findMany({
    where: { isDemo: false, createdAt: { gte: start, lt: end } },
    select: { fields: true, status: true },
  });
  const services = new Map(
    config.services.map(({ key, title }) => [
      key,
      { service: key, title, count: 0 },
    ]),
  );
  let taken = 0;
  let rejected = 0;
  for (const { fields, status } of leads) {
    if (status === 'taken') taken++;
    if (status === 'rejected') rejected++;

    const key = serviceFieldsSchema.safeParse(fields).data?.service;
    const service = key && services.get(key);
    if (service) service.count++;
  }
  return {
    total: leads.length,
    taken,
    rejected,
    topServices: [...services.values()]
      .filter(({ count }) => count > 0)
      .sort((left, right) => right.count - left.count),
  };
};

export const getWeekStats = async (
  db: Prisma.TransactionClient,
  timezone: string,
  role: PanelRole,
  now = new Date(),
): Promise<PanelWeekStats> => {
  const days = getLocalWeekDays(now, timezone).map((day) => ({
    ...day,
    count: 0,
  }));
  const leads = await db.lead.findMany({
    where: {
      ...visibleLeads(role),
      createdAt: { gte: days[0].start, lte: now },
    },
    select: { createdAt: true, status: true, missing: true },
  });

  let taken = 0;
  let rejected = 0;
  let complete = 0;
  for (const { createdAt, status, missing } of leads) {
    const day = days.find(
      ({ start, end }) => createdAt >= start && createdAt < end,
    );
    if (day) day.count++;
    if (status === 'taken') taken++;
    if (status === 'rejected') rejected++;
    if (!missing.length) complete++;
  }

  return {
    days: days.map(({ date, count }) => ({ date, count })),
    total: leads.length,
    taken,
    rejected,
    complete,
  };
};
