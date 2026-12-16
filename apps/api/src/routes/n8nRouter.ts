import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { leadIdSchema, type BusinessConfig } from 'shared';
import { z } from 'zod';
import { createN8nController } from '../controllers/N8nController.js';
import { setServiceErrorHandler } from '../middleware/serviceError.js';
import { requireServiceToken } from '../middleware/serviceToken.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  getDueReminders,
  markReminderSent,
} from '../service/reminder-service.js';
import { getDailyStats } from '../service/stats-service.js';

export interface N8nOptions {
  db: PrismaClient;
  config: BusinessConfig;
  serviceToken: string;
  reminderAfterWorkingHours: number;
  webhookUrl?: string;
}

const dueRequestSchema = z.object({
  query: z.object({ leadId: leadIdSchema.optional() }),
});
const markSentRequestSchema = z.object({
  params: z.object({ leadId: leadIdSchema }),
  query: z.object({ recipient: z.literal('owner').optional() }),
});
const dailyStatsRequestSchema = z.object({
  query: z.object({ date: z.iso.date() }),
});

export const n8nRouter: FastifyPluginAsync<N8nOptions> = async (
  app,
  options,
) => {
  const { db, config, serviceToken, reminderAfterWorkingHours } = options;
  const controller = createN8nController({
    getDue: (leadId) =>
      getDueReminders(
        db,
        config.workingHours,
        reminderAfterWorkingHours,
        new Date(),
        leadId,
      ),
    markSent: (leadId, ownerOnly) => markReminderSent(db, leadId, ownerOnly),
    getStats: (date) => getDailyStats(db, config, date),
  });

  app.addHook('onRequest', requireServiceToken(serviceToken));
  setServiceErrorHandler(app, 'n8n request failed');

  app.get(
    '/reminders/due',
    validateRequest(dueRequestSchema, ({ query }) =>
      controller.due(query.leadId),
    ),
  );
  app.post(
    '/reminders/:leadId/sent',
    validateRequest(markSentRequestSchema, ({ params, query }, reply) =>
      controller.sent(params.leadId, query.recipient === 'owner', reply),
    ),
  );
  app.get(
    '/stats/daily',
    validateRequest(dailyStatsRequestSchema, ({ query }) =>
      controller.dailyStats(query.date),
    ),
  );
};
