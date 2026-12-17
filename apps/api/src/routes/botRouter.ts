import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import {
  botInviteSchema,
  botLeadStatusSchema,
  botMessageSchema,
  botNewLeadSchema,
  botStartSchema,
  leadIdSchema,
  type BusinessConfig,
} from 'shared';
import { z, type ZodType } from 'zod';
import { createBotController } from '../controllers/BotController.js';
import type { LlmClient } from '../integrations/llm/index.js';
import { setServiceErrorHandler } from '../middleware/serviceError.js';
import { requireServiceToken } from '../middleware/serviceToken.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { createConversationService } from '../service/conversation-service.js';
import { createInvite, redeemInvite } from '../service/invite-service.js';
import { changeStatus } from '../service/lead-service.js';

export interface BotOptions {
  db: PrismaClient;
  llm: LlmClient;
  config: BusinessConfig;
  serviceToken: string;
  ownerTelegramId?: string;
}

const leadStatusRequestSchema = z.object({
  params: z.object({ id: leadIdSchema }),
  body: botLeadStatusSchema,
});

const validateBody = <T>(
  schema: ZodType<T>,
  handler: (body: T, reply: FastifyReply) => unknown,
) =>
  validateRequest(z.object({ body: schema }), ({ body }, reply) =>
    handler(body, reply),
  );

export const botRouter: FastifyPluginAsync<BotOptions> = async (
  app,
  options,
) => {
  const { db, ownerTelegramId, serviceToken } = options;
  const controller = createBotController({
    redeemInvite: (body) => redeemInvite(db, body),
    createInvite: (body) => createInvite(db, body),
    changeStatus: (id, status) =>
      changeStatus(db, id, status, { isDemo: false }),
    ownerTelegramId,
    conversation: createConversationService(options),
    logger: app.log,
  });

  app.addHook('onRequest', requireServiceToken(serviceToken));
  setServiceErrorHandler(app, 'Bot request failed');

  app.post('/start', validateBody(botStartSchema, controller.start));
  app.post('/messages', validateBody(botMessageSchema, controller.message));
  app.post('/leads/new', validateBody(botNewLeadSchema, controller.newLead));
  app.post('/invites', validateBody(botInviteSchema, controller.invite));
  app.patch(
    '/leads/:id/status',
    validateRequest(leadStatusRequestSchema, ({ params, body }, reply) =>
      controller.changeStatus(params.id, body, reply),
    ),
  );
};
