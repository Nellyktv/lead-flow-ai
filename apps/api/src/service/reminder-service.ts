import type { PrismaClient } from '@prisma/client';
import { addWorkingHours, isWorkingTime, type WorkingHours } from 'shared';

export const REMINDER_AFTER_WORKING_HOURS = 2;

export const getDueReminders = async (
  db: PrismaClient,
  workingHours: WorkingHours,
  afterHours: number,
  now = new Date(),
  leadId?: string,
) => {
  if (!isWorkingTime(now, workingHours)) return [];

  const leads = await db.lead.findMany({
    where: {
      ...(leadId && { id: leadId }),
      status: 'new',
      isDemo: false,
      reminderSentAt: null,
      createdAt: { lte: now },
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      createdAt: true,
      ownerReminderSentAt: true,
      conversation: { select: { client: { select: { telegramId: true } } } },
    },
  });

  return leads
    .filter(
      ({ createdAt }) =>
        addWorkingHours(createdAt, afterHours, workingHours) <= now,
    )
    .map(({ id, conversation, ownerReminderSentAt }) => ({
      leadId: id,
      clientTelegramId: conversation.client.telegramId,
      ownerNotified: Boolean(ownerReminderSentAt),
    }));
};

export const markReminderSent = async (
  db: PrismaClient,
  leadId: string,
  ownerOnly: boolean,
  now = new Date(),
) => {
  const field = ownerOnly ? 'ownerReminderSentAt' : 'reminderSentAt';
  const { count } = await db.lead.updateMany({
    where: { id: leadId, status: 'new', reminderSentAt: null, [field]: null },
    data: { [field]: now },
  });
  if (count) return 'sent';

  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: { reminderSentAt: true, ownerReminderSentAt: true },
  });
  if (!lead) return 'not_found';
  if (lead.reminderSentAt || lead[field]) return 'sent';
  return 'conflict';
};
