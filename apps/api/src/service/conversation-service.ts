import type { PrismaClient } from '@prisma/client';
import {
  botReplies,
  type AgentAction,
  type BotMessage,
  type BotMessageResult,
  type BusinessConfig,
} from 'shared';
import { runAgent } from '../agent/run-agent.js';
import { getLeadReply, getOwnerCardText } from '../i18n/replies.js';
import ru from '../i18n/ru.json' with { type: 'json' };
import type { LlmClient, LlmRequest } from '../integrations/llm/index.js';
import { createLead } from './lead-service.js';
import {
  getMessageReply,
  getSavedMessageReply,
  saveIncomingMessage,
  saveMessageReply,
  type BotTurn,
} from './message-service.js';
import { isUniqueConstraint } from './unique-constraint.js';
import { consumeModelRequest } from './usage-service.js';

interface ConversationOptions {
  db: PrismaClient;
  llm: LlmClient;
  config: BusinessConfig;
}

const getReply = (action: AgentAction, config: BusinessConfig) => {
  if (action.type === 'ask_clarification') return action.question;
  if (action.type !== 'save_lead') return action.reply;
  return getLeadReply(config, action.fields, action.missing);
};

const saveAgentAction = async (
  db: PrismaClient,
  turn: BotTurn,
  action: AgentAction,
  config: BusinessConfig,
): Promise<BotMessageResult> => {
  const result = await db.$transaction(async (tx) => {
    const { conversationId } = turn;
    const lead =
      action.type === 'save_lead'
        ? await createLead(
            conversationId,
            action.fields,
            action.missing,
            tx,
            turn.trial,
          )
        : null;

    if (action.type === 'ask_clarification') {
      await tx.conversation.update({
        where: { id: conversationId },
        data: { clarificationsAsked: { increment: 1 } },
      });
    }
    return saveMessageReply(tx, turn, {
      reply: turn.trial && lead ? ru.trialAccepted : getReply(action, config),
      leadId: lead?.id ?? null,
    });
  });

  if (turn.trial || action.type !== 'save_lead' || !result.leadId)
    return result;
  return {
    ...result,
    ownerCard: {
      leadId: result.leadId,
      text: getOwnerCardText(config, action.fields, action.missing),
    },
  };
};

const findLead = (db: PrismaClient, conversationId: string) =>
  db.lead.findUnique({ where: { conversationId }, select: { id: true } });

const saveSupplement = (db: PrismaClient, turn: BotTurn, leadId: string) =>
  saveMessageReply(db, turn, { reply: ru.leadSupplementReply, leadId });

const saveActionOrSupplement = async (
  db: PrismaClient,
  turn: BotTurn,
  action: AgentAction,
  config: BusinessConfig,
) => {
  try {
    return await saveAgentAction(db, turn, action, config);
  } catch (error) {
    if (!isUniqueConstraint(error, 'Lead', 'conversationId')) throw error;
    const lead = await findLead(db, turn.conversationId);
    if (!lead) throw error;
    return saveSupplement(db, turn, lead.id);
  }
};

export const createConversationService = ({
  db,
  llm,
  config,
}: ConversationOptions) => {
  const pending = new Map<string, Promise<BotMessageResult>>();
  const localDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.workingHours.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const processMessage = async (
    message: BotMessage,
  ): Promise<BotMessageResult> => {
    const { accepted, reason } = await saveIncomingMessage(
      db,
      message,
      localDate,
    );
    if (!accepted) {
      if (reason === 'trial_expired')
        return { reply: ru.trialExpired, leadId: null, ownerCard: null };
      const reply =
        reason === 'start_required'
          ? botReplies.startRequired
          : ru.dailyLimitReply;
      return { reply, leadId: null, ownerCard: null };
    }
    const reply = getMessageReply(accepted);
    if (reply) return reply;

    try {
      const { conversationId, id, conversation } = accepted;
      const lead = await findLead(db, conversationId);
      if (lead) return await saveSupplement(db, accepted, lead.id);

      const history = await db.message.findMany({
        where: { conversationId, id: { lte: id } },
        orderBy: { id: 'asc' },
        select: { from: true, text: true },
      });
      let limitReached = false;
      const chat = async (request: LlmRequest) => {
        if (!(await consumeModelRequest(db, localDate))) {
          limitReached = true;
          throw new Error('Daily model limit reached');
        }
        return llm.chat(request);
      };
      const action = await runAgent({
        history,
        llm: { chat },
        config,
        clarificationsAsked: conversation.clarificationsAsked,
      });
      if (limitReached)
        return await saveMessageReply(db, accepted, {
          reply: ru.dailyLimitReply,
          leadId: null,
        });
      return await saveActionOrSupplement(db, accepted, action, config);
    } catch (error) {
      if (!isUniqueConstraint(error, 'Message', 'replyToId')) throw error;
      const reply = await getSavedMessageReply(db, message);
      if (!reply) throw error;
      return reply;
    }
  };

  const handleMessage = async (message: BotMessage) => {
    const { telegramId } = message;
    const previous = pending.get(telegramId);
    const next = (previous ?? Promise.resolve()).then(
      () => processMessage(message),
      () => processMessage(message),
    );
    pending.set(telegramId, next);
    try {
      return await next;
    } finally {
      if (pending.get(telegramId) === next) pending.delete(telegramId);
    }
  };

  return { handleMessage };
};
