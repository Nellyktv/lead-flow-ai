import { randomBytes } from 'node:crypto';
import type { Invite, Prisma, PrismaClient } from '@prisma/client';
import type { BotInvite, BotStart, BotStartResult } from 'shared';
import { activateTrial, TRIAL_PREFIX } from './trial-service.js';
import { getInviteTable } from '../db.js';

const INVITE_RANDOM_BYTES = 24;
const MS_PER_DAY = 86_400_000;
type InviteUsage = Pick<Invite, 'id' | 'uses' | 'maxUses' | 'expiresAt'>;

export const createInvite = async (
  db: PrismaClient,
  { maxUses, days }: Pick<BotInvite, 'maxUses' | 'days'>,
) => {
  const expiresAt = new Date(Date.now() + days * MS_PER_DAY);
  if (!Number.isFinite(expiresAt.getTime())) return null;

  return db.invite.create({
    data: {
      code: randomBytes(INVITE_RANDOM_BYTES).toString('base64url'),
      maxUses,
      expiresAt,
    },
    select: { code: true },
  });
};

const returnToWork = async (
  tx: Prisma.TransactionClient,
  telegramId: string,
) => {
  await tx.client.updateMany({
    where: { telegramId, trialMode: true },
    data: { trialMode: false },
  });
  await tx.demoTrial.updateMany({
    where: { account: { telegramId } },
    data: { activeFor: null },
  });
  return { ok: true } as const;
};

export const redeemInvite = (
  db: PrismaClient,
  { telegramId, code, updateId }: BotStart,
): Promise<BotStartResult> =>
  code?.startsWith(TRIAL_PREFIX)
    ? activateTrial(db, telegramId, code, updateId)
    : db.$transaction(async (tx) => {
        if (code === undefined) {
          await tx.client.createMany({
            data: { telegramId },
            skipDuplicates: true,
          });
          return returnToWork(tx, telegramId);
        }

        const client = await tx.client.findUnique({ where: { telegramId } });
        if (client && !client.trialMode) return { ok: true };

        const [invite] = await tx.$queryRaw<InviteUsage[]>`
      SELECT "id", "uses", "maxUses", "expiresAt"
      FROM ${getInviteTable(db)} WHERE "code" = ${code} FOR UPDATE
    `;
        if (!invite) return { ok: false, reason: 'invalid' };

        const activated = await tx.client.findUnique({ where: { telegramId } });
        if (activated && !activated.trialMode) return { ok: true };
        if (invite.expiresAt.getTime() <= Date.now())
          return { ok: false, reason: 'expired' };
        if (invite.uses >= invite.maxUses)
          return { ok: false, reason: 'exhausted' };

        if (activated) return returnToWork(tx, telegramId);

        const inserted = await tx.client.createMany({
          data: { telegramId, inviteId: invite.id },
          skipDuplicates: true,
        });
        if (!inserted.count) return { ok: true };

        await tx.invite.update({
          where: { id: invite.id },
          data: { uses: { increment: 1 } },
        });
        return { ok: true };
      });
