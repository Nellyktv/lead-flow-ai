import type { PrismaClient } from '@prisma/client';
import type { BusinessConfig } from 'shared';
import { visibleLeads } from '../src/service/panel-leads-service.js';
import { buildDemoLeads } from './demo-data.js';
import { seedDemoLeads } from './seed-demo-leads.js';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface RefreshOptions {
  allowCreate: boolean;
  now?: Date;
}

// Статистика показывает последние семь дней, поэтому старый набор пересоздаём.
export const refreshDemoLeads = async (
  db: PrismaClient,
  config: BusinessConfig,
  { allowCreate, now = new Date() }: RefreshOptions,
) => {
  const newest = await db.lead.findFirst({
    where: visibleLeads('demo'),
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  const outdated = newest
    ? now.getTime() - newest.createdAt.getTime() > MAX_AGE_MS
    : allowCreate;
  if (!outdated) return false;

  await seedDemoLeads(db, buildDemoLeads(config, now));
  return true;
};
