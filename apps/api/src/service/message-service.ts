import type { Prisma, PrismaClient } from '@prisma/client';
import type { BotMessage, BotMessageResult } from 'shared';
import { isUniqueConstraint } from './unique-constraint.js';
import { consumeDailyMessage } from './usage-service.js';

const findAcceptedMessage = (
  db: Prisma.TransactionClient,
  { updateId, telegramId, text }: BotMessage,
) =>
  db.message
    .findUnique({
      where: {
        updateId: BigInt(updateId),
        text,
        conversation: {
          client: {
            OR: [
              { telegramId },
              {
                trial: {
                  account: { telegramId },
                  expiresAt: { gt: new Date() },
                },
              },
            ],
          },
        },
      },
      select: {
        id: true,
        conversationId: true,
        conversation: {
          select: {
            clarificationsAsked: true,
            client: { select: { trial: { select: { id: true } } } },
          },
        },
        reply: { select: { text: true, replyLeadId: true } },
      },
    })
    .then(
      (row) =>
        row && {
          ...row,
          trial: Boolean(row.conversation.client?.trial),
        },
    );

export interface BotTurn {
  id: number;
  conversationId: string;
  trial?: boolean;
}

export const getMessageReply = (message: {
  reply: { text: string; replyLeadId: string | null } | null;
}): BotMessageResult | undefined =>
  message.reply
    ? {
        reply: message.reply.text,
        leadId: message.reply.replyLeadId,
        ownerCard: null,
      }
    : undefined;

export const getChatClient = async (
  db: Prisma.TransactionClient,
  telegramId: string,
) => {
  const client = await db.client.findUnique({
    where: { telegramId },
    select: {
      id: true,
      trialMode: true,
      activeTrial: { select: { clientId: true, expiresAt: true } },
    },
  });
  if (!client) return { reason: 'start_required' } as const;

  const trial = client.activeTrial;
  if (
    (client.trialMode && !trial) ||
    (trial && (!trial.clientId || trial.expiresAt.getTime() <= Date.now()))
  )
    return { reason: 'trial_expired' } as const;
  return {
    accountId: client.id,
    clientId: trial?.clientId ?? client.id,
    trial: Boolean(trial),
  };
};

export const saveIncomingMessage = async (
  db: PrismaClient,
  message: BotMessage,
  localDate: Intl.DateTimeFormat,
) => {
  try {
    return await db.$transaction(async (tx) => {
      const { telegramId, text, updateId } = message;
      const client = await getChatClient(tx, telegramId);
      if (client.reason) return { reason: client.reason };
      const accepted = await findAcceptedMessage(tx, message);
      if (accepted) return { accepted };

      if (!(await consumeDailyMessage(tx, client.accountId, localDate))) {
        const duplicate = await findAcceptedMessage(tx, message);
        return duplicate
          ? { accepted: duplicate }
          : ({ reason: 'daily_limit' } as const);
      }

      const { clientId } = client;
      const conversation = await tx.conversation.upsert({
        where: { activeFor: clientId },
        create: { clientId, activeFor: clientId },
        update: { activeFor: clientId },
      });
      const { id } = await tx.message.create({
        data: {
          conversationId: conversation.id,
          from: 'client',
          text,
          updateId: BigInt(updateId),
        },
        select: { id: true },
      });
      return {
        accepted: {
          id,
          conversationId: conversation.id,
          conversation,
          trial: client.trial,
          reply: null,
        },
      };
    });
  } catch (error) {
    if (!isUniqueConstraint(error, 'Message', 'updateId')) throw error;
    const accepted = await findAcceptedMessage(db, message);
    if (!accepted) throw error;
    return { accepted };
  }
};

export const saveMessageReply = async (
  db: Prisma.TransactionClient,
  { id, conversationId }: BotTurn,
  { reply, leadId }: Pick<BotMessageResult, 'reply' | 'leadId'>,
): Promise<BotMessageResult> => {
  await db.message.create({
    data: {
      conversationId,
      from: 'studio',
      text: reply,
      replyToId: id,
      replyLeadId: leadId,
    },
  });
  return { reply, leadId, ownerCard: null };
};

export const getSavedMessageReply = async (
  db: Prisma.TransactionClient,
  message: BotMessage,
) => {
  const accepted = await findAcceptedMessage(db, message);
  return accepted ? getMessageReply(accepted) : undefined;
};
