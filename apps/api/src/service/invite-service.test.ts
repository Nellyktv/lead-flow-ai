import type { Invite } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '../db.js';
import { redeemInvite } from './invite-service.js';

const TELEGRAM_ID = '99999992';
const INVITE_CODE = 'synthetic-invite';
const INVITE_ID = 'test-invite';
const INVITE: Invite = {
  id: INVITE_ID,
  code: INVITE_CODE,
  maxUses: 1,
  uses: 0,
  expiresAt: new Date('9999-01-01T00:00:00.000Z'),
};
const REQUEST = { telegramId: TELEGRAM_ID, code: INVITE_CODE };

describe('активация приглашений', () => {
  let db: ReturnType<typeof createDb>;

  beforeEach(() => {
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    vi.spyOn(db, '$transaction').mockImplementation((run) => run(db));
    vi.spyOn(db.client, 'updateMany').mockResolvedValue({ count: 0 });
    vi.spyOn(db.demoTrial, 'updateMany').mockResolvedValue({ count: 0 });
    vi.spyOn(db, '$queryRaw').mockResolvedValue([INVITE]);
    vi.spyOn(db.client, 'findUnique').mockResolvedValue(null);
    vi.spyOn(db.client, 'createMany').mockResolvedValue({ count: 1 });
    vi.spyOn(db.invite, 'update').mockResolvedValue({ ...INVITE, uses: 1 });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.$disconnect();
  });

  it.each([1, 0])(
    'подтверждает старт без кода при числе новых записей %i',
    async (count) => {
      vi.mocked(db.client.createMany).mockResolvedValueOnce({ count });

      await expect(
        redeemInvite(db, { telegramId: TELEGRAM_ID }),
      ).resolves.toEqual({ ok: true });
      expect(db.client.createMany).toHaveBeenCalledExactlyOnceWith({
        data: { telegramId: TELEGRAM_ID },
        skipDuplicates: true,
      });
      expect(db.$queryRaw).not.toHaveBeenCalled();
      expect(db.invite.update).not.toHaveBeenCalled();
    },
  );

  it('учитывает использование при первой успешной активации', async () => {
    await expect(redeemInvite(db, REQUEST)).resolves.toEqual({ ok: true });
    expect(db.client.createMany).toHaveBeenCalledWith({
      data: { telegramId: TELEGRAM_ID, inviteId: INVITE_ID },
      skipDuplicates: true,
    });
    expect(db.invite.update).toHaveBeenCalledWith({
      where: { id: INVITE_ID },
      data: { uses: { increment: 1 } },
    });
  });

  it('не учитывает повторную активацию клиента', async () => {
    vi.mocked(db.$queryRaw).mockResolvedValueOnce([{ ...INVITE, uses: 1 }]);
    vi.mocked(db.client.findUnique).mockResolvedValueOnce({
      id: 'test-client',
      inviteId: INVITE_ID,
      telegramId: TELEGRAM_ID,
      trialMode: false,
    });

    await expect(redeemInvite(db, REQUEST)).resolves.toEqual({ ok: true });
    expect(db.client.createMany).not.toHaveBeenCalled();
    expect(db.invite.update).not.toHaveBeenCalled();
  });

  it('подтверждает доступ активированного клиента с другим кодом', async () => {
    vi.mocked(db.client.findUnique).mockResolvedValueOnce({
      id: 'test-client',
      inviteId: 'previous-invite',
      telegramId: TELEGRAM_ID,
      trialMode: false,
    });

    await expect(redeemInvite(db, REQUEST)).resolves.toEqual({ ok: true });
    expect(db.client.createMany).not.toHaveBeenCalled();
    expect(db.invite.update).not.toHaveBeenCalled();
  });

  it.each([
    { reason: 'invalid', invites: [] },
    { reason: 'expired', invites: [{ ...INVITE, expiresAt: new Date(0) }] },
    { reason: 'exhausted', invites: [{ ...INVITE, uses: 1 }] },
  ])(
    'отклоняет приглашение с причиной $reason',
    async ({ reason, invites }) => {
      vi.mocked(db.$queryRaw).mockResolvedValueOnce(invites);

      await expect(redeemInvite(db, REQUEST)).resolves.toEqual({
        ok: false,
        reason,
      });
      expect(db.client.createMany).not.toHaveBeenCalled();
      expect(db.invite.update).not.toHaveBeenCalled();
    },
  );
});
