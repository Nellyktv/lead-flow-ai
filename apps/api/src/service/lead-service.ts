import type { Prisma } from '@prisma/client';
import type { LeadDecision, LeadField, LeadFields } from 'shared';
import { getDb } from '../db.js';

export const createLead = (
  conversationId: string,
  fields: LeadFields,
  missing: LeadField[],
  db: Prisma.TransactionClient = getDb(),
  trial = false,
) =>
  db.lead.create({
    data: {
      conversationId,
      fields,
      missing,
      ...(trial ? { isDemo: true } : { outbox: { create: {} } }),
    },
  });

export const changeStatus = async (
  db: Prisma.TransactionClient,
  id: string,
  status: LeadDecision,
  visibility: Pick<Prisma.LeadWhereUniqueInput, 'isDemo' | 'conversation'> = {},
) => {
  const where = { id, ...visibility };
  const { count } = await db.lead.updateMany({
    where: { ...where, status: 'new' },
    data: { status },
  });
  if (count) return { lead: { id, status } };

  const lead = await db.lead.findUnique({
    where,
    select: { status: true },
  });
  // A row already in 'new' would match the update. Finding it here requires
  // an insert or a reset to 'new' between the two queries.
  if (!lead || lead.status === 'new') return null;
  return { status: lead.status };
};
