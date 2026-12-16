import type { Prisma } from '@prisma/client';
import {
  panelLeadSchema,
  panelMessageSchema,
  type LeadStatus,
  type PanelRole,
} from 'shared';

const LEAD_SELECT = {
  id: true,
  fields: true,
  missing: true,
  status: true,
  isDemo: true,
  createdAt: true,
} satisfies Prisma.LeadSelect;

type LeadRow = Prisma.LeadGetPayload<{ select: typeof LEAD_SELECT }>;

const toLead = (row: LeadRow) =>
  panelLeadSchema.parse({ ...row, createdAt: row.createdAt.toISOString() });

type Visibility = Pick<Prisma.LeadWhereUniqueInput, 'isDemo' | 'conversation'>;
export const visibleLeads = (role: PanelRole): Visibility =>
  role === 'demo'
    ? { isDemo: true, conversation: { client: { trial: null } } }
    : { isDemo: false };

export const visibleTrials = (id?: string): Visibility => ({
  isDemo: true,
  conversation: {
    client: { trial: { is: { id, expiresAt: { gt: new Date() } } } },
  },
});

export const getLeads = async (
  db: Prisma.TransactionClient,
  scope: PanelRole | Visibility,
  status?: LeadStatus,
) => {
  const rows = await db.lead.findMany({
    where: {
      ...(typeof scope === 'string' ? visibleLeads(scope) : scope),
      ...(status && { status }),
    },
    select: {
      ...LEAD_SELECT,
      conversation: {
        select: {
          messages: {
            where: { from: 'client' },
            orderBy: { id: 'asc' },
            take: 1,
            select: { text: true },
          },
        },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });

  return {
    items: rows.map(({ conversation, ...row }) => ({
      ...toLead(row),
      firstMessage: conversation.messages[0]?.text ?? null,
    })),
  };
};

export const getLead = async (
  db: Prisma.TransactionClient,
  scope: PanelRole | Visibility,
  id: string,
) => {
  const row = await db.lead.findFirst({
    where: { id, ...(typeof scope === 'string' ? visibleLeads(scope) : scope) },
    select: {
      ...LEAD_SELECT,
      conversation: {
        select: {
          messages: {
            select: { id: true, from: true, text: true, createdAt: true },
            orderBy: { id: 'asc' },
          },
        },
      },
    },
  });
  if (!row) return null;

  const { conversation, ...lead } = row;
  const messages = conversation.messages.map((message) =>
    panelMessageSchema.parse({
      ...message,
      createdAt: message.createdAt.toISOString(),
    }),
  );
  return { lead: toLead(lead), messages };
};
