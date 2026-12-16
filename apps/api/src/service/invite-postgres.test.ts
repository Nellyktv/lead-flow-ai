import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  describePostgres,
  testTelegramId,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';

const MS_PER_DAY = 86_400_000;

describePostgres('приглашения бота в PostgreSQL', () => {
  const fixture = useBotPostgres();
  const { allowClient, createInvite, inviteCodes, start } = fixture;

  it('одновременно открывает доступ без кода и не тратит приглашения', async () => {
    const code = await createInvite();
    const results = await Promise.all([start(), start(), start()]);
    for (const result of results) expect(result.json()).toEqual({ ok: true });
    expect((await start(code)).json()).toEqual({ ok: true });
    expect(
      await fixture.db.client.findMany({
        where: { telegramId: fixture.telegramId },
      }),
    ).toMatchObject([{ inviteId: null }]);
    expect(
      await fixture.db.invite.findUniqueOrThrow({ where: { code } }),
    ).toMatchObject({ uses: 0 });
    expect(fixture.chat).not.toHaveBeenCalled();
    expect(await fixture.getDailyUsage()).toEqual([]);
    expect(await fixture.getMessages()).toEqual([]);
  });

  it('проверяет неизвестное, истёкшее и исчерпанное приглашения', async () => {
    const expiredCode = randomUUID();
    inviteCodes.add(expiredCode);
    await fixture.db.invite.create({
      data: {
        code: expiredCode,
        maxUses: 1,
        expiresAt: new Date(Date.now() - MS_PER_DAY),
      },
    });
    const usedCode = await allowClient();

    expect((await start(randomUUID(), testTelegramId())).json()).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect((await start(expiredCode, testTelegramId())).json()).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect((await start(usedCode, testTelegramId())).json()).toEqual({
      ok: false,
      reason: 'exhausted',
    });
  });

  it('учитывает повторный /start одного клиента один раз', async () => {
    const code = await allowClient();

    expect((await start()).json()).toEqual({ ok: true });
    expect((await start(code)).json()).toEqual({ ok: true });
    const invite = await fixture.db.invite.findUniqueOrThrow({
      where: { code },
      include: { clients: true },
    });
    expect(invite.uses).toBe(1);
    expect(invite.clients).toMatchObject([{ telegramId: fixture.telegramId }]);
  });

  it('выдаёт последнее использование только одному из параллельных клиентов', async () => {
    const code = await createInvite();
    const responses = await Promise.all([
      start(code),
      start(code, testTelegramId()),
      start(code, testTelegramId()),
    ]);

    const outcomes = responses.map((response) =>
      response.json<{ ok: boolean; reason?: string }>(),
    );
    expect(outcomes.filter(({ ok }) => ok)).toEqual([{ ok: true }]);
    expect(outcomes.filter(({ ok }) => !ok)).toEqual([
      { ok: false, reason: 'exhausted' },
      { ok: false, reason: 'exhausted' },
    ]);
    expect(
      await fixture.db.invite.findUniqueOrThrow({
        where: { code },
        include: { clients: true },
      }),
    ).toMatchObject({
      uses: 1,
      clients: [expect.any(Object)],
    });
  });
});
