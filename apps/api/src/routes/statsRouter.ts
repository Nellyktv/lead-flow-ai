import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { createWeekStatsHandler } from '../controllers/StatsController.js';
import { requireSession } from '../middleware/session.js';
import { getWeekStats } from '../service/stats-service.js';

interface StatsOptions {
  db: PrismaClient;
  timezone: string;
}

export const statsRouter: FastifyPluginAsync<StatsOptions> = async (
  app,
  { db, timezone },
) => {
  app.get(
    '/week',
    { onRequest: requireSession },
    createWeekStatsHandler((role) => getWeekStats(db, timezone, role)),
  );
};
