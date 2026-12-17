import type { PrismaClient } from '@prisma/client';
import type { DemoLead } from './demo-data.js';

const DEMO_INVITE = 'lead-flow:demo-seed';
const SEED_TIMEOUT_MS = 30_000;

export const seedDemoLeads = (db: PrismaClient, leads: DemoLead[]) =>
  db.$transaction(
    async (tx) => {
      // Writing the same invite row serializes concurrent runs of the seed.
      const inactive = { maxUses: 0, expiresAt: new Date(0) };
      const { id: inviteId } = await tx.invite.upsert({
        where: { code: DEMO_INVITE },
        create: { code: DEMO_INVITE, ...inactive },
        update: inactive,
        select: { id: true },
      });
      const clients = await tx.client.findMany({
        where: {
          inviteId,
          conversations: { some: { lead: { isDemo: true } } },
        },
        select: { id: true },
      });
      const clientIds = clients.map(({ id }) => id);
      await tx.message.deleteMany({
        where: {
          conversation: {
            clientId: { in: clientIds },
            lead: { isDemo: true },
          },
        },
      });
      await tx.lead.deleteMany({
        where: { isDemo: true, conversation: { clientId: { in: clientIds } } },
      });
      await tx.conversation.deleteMany({
        where: { clientId: { in: clientIds }, lead: null },
      });
      await tx.client.deleteMany({
        where: { id: { in: clientIds }, conversations: { none: {} } },
      });

      for (const [index, { messages, ...lead }] of leads.entries()) {
        await tx.client.create({
          data: {
            telegramId: `${DEMO_INVITE}:${index + 1}`,
            inviteId,
            conversations: {
              create: {
                createdAt: messages[0].createdAt,
                lead: { create: lead },
                messages: { create: messages },
              },
            },
          },
        });
      }
    },
    { timeout: SEED_TIMEOUT_MS },
  );
