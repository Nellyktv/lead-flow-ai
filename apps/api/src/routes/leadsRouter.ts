import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { LEAD_STATUSES, leadIdSchema, panelStatusSchema } from 'shared';
import { z } from 'zod';
import { createLeadsController } from '../controllers/LeadsController.js';
import { requireSameOrigin } from '../middleware/sameOrigin.js';
import {
  getSessionRole,
  requireOwner,
  requireSession,
} from '../middleware/session.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { changeStatus } from '../service/lead-service.js';
import {
  getLead,
  getLeads,
  visibleLeads,
} from '../service/panel-leads-service.js';

interface LeadsOptions {
  db: PrismaClient;
}

const listRequestSchema = z.object({
  query: z.strictObject({ status: z.enum(LEAD_STATUSES).optional() }),
});
export const detailRequestSchema = z.object({
  params: z.object({ id: leadIdSchema }),
});
export const statusRequestSchema = detailRequestSchema.extend({
  body: panelStatusSchema,
});

export const leadsRouter: FastifyPluginAsync<LeadsOptions> = async (
  app,
  { db },
) => {
  const controller = createLeadsController({
    getLeads: (role, status) => getLeads(db, role, status),
    getLead: (role, id) => getLead(db, role, id),
    changeStatus: (id, status) =>
      changeStatus(db, id, status, visibleLeads('owner')),
  });

  app.addHook('onRequest', requireSession);
  app.get(
    '/',
    validateRequest(listRequestSchema, ({ query }, _reply, request) =>
      controller.list(getSessionRole(request), query.status),
    ),
  );
  app.get(
    '/:id',
    validateRequest(detailRequestSchema, ({ params }, reply, request) =>
      controller.detail(getSessionRole(request), params.id, reply),
    ),
  );
  app.patch(
    '/:id/status',
    { onRequest: [requireSameOrigin, requireOwner] },
    validateRequest(statusRequestSchema, ({ params, body }, reply) =>
      controller.changeStatus(params.id, body.status, reply),
    ),
  );
};
