import type { PrismaClient } from '@prisma/client';
import {
  botReplies,
  type AgentAction,
  type BotMessage,
  type BotMessageResult,
  type BotNewLead,
  type BotNewLeadResult,
  type BusinessConfig,
} from 'shared';
import { runAgent } from '../agent/run-agent.js';
import { getLeadReply, getOwnerCardText } from '../i18n/replies.js';
import ru from '../i18n/ru.json' with { type: 'json' };
import type { LlmClient, LlmRequest } from '../integrations/llm/index.js';
import { createLead } from './lead-service.js';
import {
  getChatClient,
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

const UPDATE_ORDER_WINDOW_MS = 24 * 60 * 60 * 1000;

const REFUSAL = {
  start_required: botReplies.startRequired,
  trial_expired: ru.trialExpired,
  daily_limit: ru.dailyLimitReply,
};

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
  const pending = new Map<string, Promise<unknown>>();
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
    if (!accepted)
      return { reply: REFUSAL[reason], leadId: null, ownerCard: null };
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

  const enqueue = async <T>(telegramId: string, run: () => Promise<T>) => {
    const previous = pending.get(telegramId) ?? Promise.resolve();
    const next = previous.then(run, run);
    pending.set(telegramId, next);
    try {
      return await next;
    } finally {
      if (pending.get(telegramId) === next) pending.delete(telegramId);
    }
  };

  const handleMessage = (message: BotMessage) =>
    enqueue(message.telegramId, () => processMessage(message));

  const startNewLead = ({
    telegramId,
    updateId,
  }: BotNewLead): Promise<BotNewLeadResult> =>
    enqueue(telegramId, async () => {
      try {
        return await db.$transaction(async (tx) => {
          const client = await getChatClient(tx, telegramId);
          if (client.reason) return { reply: REFUSAL[client.reason] };
          const { count } = await tx.conversation.updateMany({
            where: {
              activeFor: client.clientId,
              lead: { isNot: null },
              // Пустая /new не оставляет записи. Её повтор не должен
              // закрывать заявку, появившуюся позже в очереди Telegram.
              messages:
                updateId === undefined
                  ? undefined
                  : {
                      none: {
                        updateId: { gt: updateId },
                        createdAt: {
                          gte: new Date(Date.now() - UPDATE_ORDER_WINDOW_MS),
                        },
                      },
                    },
            },
            data: { activeFor: null, closedByUpdateId: updateId },
          });
          if (!count) {
            const started = await tx.conversation.findFirst({
              where: {
                activeFor: client.clientId,
                lead: null,
                messages: { some: { from: 'client' } },
              },
              select: { id: true },
            });
            if (started) return { reply: ru.continueLeadReply };
          }
          return { reply: ru.newLeadReply };
        });
      } catch (error) {
        // Telegram повторил действие после сохранения следующей заявки.
        if (!isUniqueConstraint(error, 'Conversation', 'closedByUpdateId'))
          throw error;
        return { reply: ru.newLeadReply };
      }
    });

  return { handleMessage, startNewLead };
};
