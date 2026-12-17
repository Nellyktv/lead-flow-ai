import type { FastifyBaseLogger, FastifyReply } from 'fastify';
import {
  botReplies,
  type BotInvite,
  type BotLeadStatus,
  type BotLeadStatusConflict,
  type BotLeadStatusResult,
  type BotMessage,
  type BotStart,
  type BotStartResult,
} from 'shared';
import type { createConversationService } from '../service/conversation-service.js';

interface BotControllerOptions {
  redeemInvite: (body: BotStart) => Promise<BotStartResult>;
  createInvite: (body: BotInvite) => Promise<{ code: string } | null>;
  changeStatus: (
    id: string,
    status: BotLeadStatus['status'],
  ) => Promise<BotLeadStatusResult | BotLeadStatusConflict | null>;
  ownerTelegramId?: string;
  conversation: ReturnType<typeof createConversationService>;
  logger: FastifyBaseLogger;
}

export const createBotController = ({
  redeemInvite,
  createInvite,
  changeStatus,
  ownerTelegramId,
  conversation,
  logger,
}: BotControllerOptions) => ({
  start: redeemInvite,
  newLead: conversation.startNewLead,
  message: async (body: BotMessage, reply: FastifyReply) => {
    try {
      return await conversation.handleMessage(body);
    } catch {
      logger.error('Bot message processing failed');
      return reply
        .code(500)
        .send({ reply: botReplies.unavailable, leadId: null, ownerCard: null });
    }
  },
  invite: async (body: BotInvite, reply: FastifyReply) => {
    if (body.ownerTelegramId !== ownerTelegramId)
      return reply.code(403).send({ error: 'forbidden' });
    const invite = await createInvite(body);
    if (!invite) return reply.code(400).send({ error: 'invalid_request' });
    return invite;
  },
  changeStatus: async (
    id: string,
    body: BotLeadStatus,
    reply: FastifyReply,
  ) => {
    if (body.actorTelegramId !== ownerTelegramId)
      return reply.code(403).send({ error: 'forbidden' });

    const result = await changeStatus(id, body.status);
    if (!result) return reply.code(404).send({ error: 'not_found' });
    if ('status' in result)
      return reply.code(409).send({ status: result.status });
    return result;
  },
});
