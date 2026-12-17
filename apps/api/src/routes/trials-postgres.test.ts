import { createHash, randomUUID } from 'node:crypto';
import {
  DAILY_MESSAGE_LIMIT,
  panelDetailSchema,
  panelListSchema,
  panelTrialsSchema,
} from 'shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import ru from '../i18n/ru.json' with { type: 'json' };
import { activateTrial, purgeExpiredTrials } from '../service/trial-service.js';
import {
  TEST_LEAD_TEXT,
  TEST_SAVE_LEAD,
  testTool,
} from '../test/bot-fixtures.js';
import {
  describePostgres,
  testTelegramId,
  testUpdateId,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';
import { TEST_PANEL_PASSWORD } from '../test/panel-fixtures.js';

const BOT_USERNAME = 'TestTrialBot';
const NEW_LEAD_URL = `https://t.me/${BOT_USERNAME}?start=new`;
const EMPTY_TRIALS = { url: null, connected: false, items: [] };
const INVALID_CODE = { ok: false, reason: 'invalid' };
const ACTIVATED = { ok: true, trial: true };
const FAQ_TEXT = 'Уточните вопрос, пожалуйста.';
const FAQ_REPLY = testTool('answer_faq', { reply: FAQ_TEXT });

describePostgres('персональное демо в PostgreSQL', () => {
  beforeEach(() => {
    vi.stubEnv('BOT_SERVICE_TOKEN', '');
    vi.stubEnv('N8N_SERVICE_TOKEN', '');
  });
  const bot = useBotPostgres();
  const trialIds = new Set<string>();
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    app = createApp({
      panel: {
        db: bot.db,
        ownerPassword: TEST_PANEL_PASSWORD,
        sessionSecret: 'synthetic-trial-session-secret-for-inject',
        trialBotUsername: BOT_USERNAME,
      },
    });
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
    const ids = [...trialIds];
    if (!ids.length) return;
    await bot.db.demoTrial.updateMany({
      where: { id: { in: ids } },
      data: { expiresAt: new Date(0) },
    });
    await purgeExpiredTrials(bot.db, ids);
    trialIds.clear();
  });

  const postSession = (kind: 'trial' | 'demo' | 'login') =>
    app.inject({
      method: 'POST',
      url: `/auth/${kind}`,
      ...(kind === 'login'
        ? { payload: { password: TEST_PANEL_PASSWORD } }
        : {}),
    });

  const sessionHeaders = (
    response: Awaited<ReturnType<typeof postSession>>,
  ) => {
    const cookie = response.cookies.find(
      ({ name }) => name === 'lead_flow_session',
    );
    if (!cookie?.value) throw new Error('В ответе нет cookie сессии');
    return { cookie: `${cookie.name}=${encodeURIComponent(cookie.value)}` };
  };
  type SessionHeaders = ReturnType<typeof sessionHeaders>;

  const getTrials = (headers: SessionHeaders) =>
    app.inject({ url: '/trials', headers });

  const createTrial = async () => {
    const session = await postSession('trial');
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ role: 'demo' });
    const headers = sessionHeaders(session);
    const response = await getTrials(headers);
    expect(response.statusCode).toBe(200);
    const { url } = response.json<{ url: string }>();
    const code = new URL(url).searchParams.get('start');
    if (!code) throw new Error('В демоссылке отсутствует код');
    const id = createHash('sha256').update(code).digest('hex');
    trialIds.add(id);
    expect(url).toBe(`https://t.me/${BOT_USERNAME}?start=${code}`);
    expect(code).toMatch(/^trial_[\w-]+$/u);
    expect(response.json()).toEqual({ ...EMPTY_TRIALS, url });
    return { headers, code, id };
  };

  const activate = async (code: string, telegramId = bot.telegramId) => {
    expect((await bot.start(undefined, telegramId)).json()).toEqual({
      ok: true,
    });
    expect((await bot.start(code, telegramId)).json()).toEqual(ACTIVATED);
  };

  const submitTrialLead = async (telegramId = bot.telegramId) => {
    bot.chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    const response = await bot.send(TEST_LEAD_TEXT, testUpdateId(), telegramId);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      leadId: expect.any(String),
      ownerCard: null,
    });
    const { leadId } = response.json<{ leadId: string }>();
    expect(await bot.db.outbox.findUnique({ where: { leadId } })).toBeNull();
    return leadId;
  };

  const getDetail = (id: string, headers: SessionHeaders) =>
    app.inject({ url: `/trials/${id}`, headers });

  const takeTrial = (id: string, headers: SessionHeaders) =>
    app.inject({
      method: 'PATCH',
      url: `/trials/${id}/status`,
      headers,
      payload: { status: 'taken' },
    });

  it('не заменяет открытую сессию владелицы и отклоняет запрос с другого сайта', async () => {
    const owner = sessionHeaders(await postSession('login'));
    const res = await app.inject({
      method: 'POST',
      url: '/auth/trial',
      headers: owner,
    });
    expect(res.statusCode).toBe(409);
    expect(res.cookies).toEqual([]);
    const denied = await app.inject({
      method: 'POST',
      url: '/auth/trial',
      headers: { origin: 'https://other.invalid' },
    });
    expect(denied.statusCode).toBe(403);
  });

  it('повтор доставки одного обновления безопасен, доступ к чужому коду закрыт', async () => {
    const { code } = await createTrial();
    await bot.start();
    const updateId = testUpdateId();
    const claim = (id: string) => activateTrial(bot.db, id, code, updateId);
    expect(await claim(bot.telegramId)).toEqual(ACTIVATED);
    expect(await claim(bot.telegramId)).toEqual(ACTIVATED);
    expect(await claim(testTelegramId())).toEqual(INVALID_CODE);
  });

  it('после очистки требуется явный старт перед возвратом в рабочий чат', async () => {
    const { code, id } = await createTrial();
    await activate(code);
    await bot.db.demoTrial.update({
      where: { id },
      data: { expiresAt: new Date(0) },
    });
    await purgeExpiredTrials(bot.db, [id]);
    expect((await bot.send(TEST_LEAD_TEXT)).json()).toMatchObject({
      reply: ru.trialExpired,
    });
    expect(bot.chat).not.toHaveBeenCalled();
    expect(await bot.getMessages()).toEqual([]);
    await bot.start();
    bot.chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    expect((await bot.send(TEST_LEAD_TEXT)).statusCode).toBe(200);
    expect(await bot.getLeads()).toMatchObject([{ isDemo: false }]);
  });

  it('выдаёт ссылку только в персональной демосессии', async () => {
    await createTrial();
    const regular = sessionHeaders(await postSession('demo'));
    expect((await getTrials(regular)).json()).toEqual(EMPTY_TRIALS);
    expect((await app.inject('/trials')).statusCode).toBe(401);
  });

  it('позволяет активировать код один раз при одновременных запросах', async () => {
    const { code, headers } = await createTrial();
    try {
      const attempts = await Promise.all([bot.start(code), bot.start(code)]);
      expect(attempts.map((response) => response.json())).toEqual(
        expect.arrayContaining([ACTIVATED, INVALID_CODE]),
      );
      expect((await bot.start(code)).json()).toEqual(INVALID_CODE);
      expect((await bot.start('trial_synthetic-unknown')).json()).toEqual(
        INVALID_CODE,
      );
      expect((await getTrials(headers)).json()).toEqual({
        ...EMPTY_TRIALS,
        connected: true,
      });
    } finally {
      await bot.start();
    }
  });

  it('изолирует в том числе вторую заявку посетителя и даёт владелице управлять всеми', async () => {
    const mine = await createTrial();
    const other = await createTrial();
    const otherId = testTelegramId();
    const owner = sessionHeaders(await postSession('login'));
    const regular = sessionHeaders(await postSession('demo'));
    const originalStats = await app.inject({
      url: '/stats/week',
      headers: owner,
    });
    expect(originalStats.statusCode).toBe(200);
    await activate(mine.code);
    await activate(other.code, otherId);
    const myLead = await submitTrialLead();
    const active = panelTrialsSchema.parse(
      (await getTrials(mine.headers)).json(),
    );
    expect(active).toMatchObject({
      connected: true,
      url: NEW_LEAD_URL,
      items: [{ id: myLead }],
    });
    expect((await bot.startNewLead()).statusCode).toBe(200);
    const mySecondLead = await submitTrialLead();
    expect(mySecondLead).not.toBe(myLead);
    const myIds = [myLead, mySecondLead];
    const otherLead = await submitTrialLead(otherId);

    expect((await getTrials(mine.headers)).json()).toMatchObject({
      url: NEW_LEAD_URL,
      connected: true,
      items: expect.arrayContaining(
        myIds.map((id) =>
          expect.objectContaining({ id, status: 'new', isDemo: true }),
        ),
      ),
    });
    expect(
      (await getTrials(mine.headers)).json<{ items: unknown[] }>().items,
    ).toHaveLength(2);
    const detail = await getDetail(myLead, mine.headers);
    expect(detail.statusCode).toBe(200);
    expect(panelDetailSchema.parse(detail.json())).toMatchObject({
      lead: { id: myLead, isDemo: true },
      messages: expect.arrayContaining([
        expect.objectContaining({ text: TEST_LEAD_TEXT }),
      ]),
    });
    for (const headers of [other.headers, regular]) {
      for (const id of myIds) {
        expect((await getDetail(id, headers)).statusCode).toBe(404);
        expect((await takeTrial(id, headers)).statusCode).toBe(404);
      }
    }
    expect((await getDetail(mySecondLead, mine.headers)).statusCode).toBe(200);
    expect((await getDetail(otherLead, mine.headers)).statusCode).toBe(404);
    expect((await getTrials(regular)).json()).toEqual(EMPTY_TRIALS);
    expect((await getTrials(owner)).json()).toMatchObject({
      connected: false,
      url: null,
      items: expect.arrayContaining([
        expect.objectContaining({ id: myLead, isDemo: true }),
        expect.objectContaining({ id: mySecondLead, isDemo: true }),
        expect.objectContaining({ id: otherLead, isDemo: true }),
      ]),
    });
    expect((await getDetail(otherLead, owner)).statusCode).toBe(200);
    expect((await takeTrial(myLead, mine.headers)).statusCode).toBe(200);
    expect((await takeTrial(mySecondLead, owner)).statusCode).toBe(200);
    expect((await takeTrial(otherLead, owner)).statusCode).toBe(200);
    expect((await getTrials(mine.headers)).json()).toMatchObject({
      items: expect.arrayContaining(
        myIds.map((id) => expect.objectContaining({ id, status: 'taken' })),
      ),
    });
    expect(
      await bot.db.outbox.count({
        where: { leadId: { in: [...myIds, otherLead] } },
      }),
    ).toBe(0);
    for (const headers of [owner, regular, mine.headers]) {
      const regularList = await app.inject({ url: '/leads', headers });
      expect(regularList.statusCode).toBe(200);
      const { items } = panelListSchema.parse(regularList.json());
      const visibleIds = items.map(({ id }) => id);
      expect(visibleIds).not.toContain(myLead);
      expect(visibleIds).not.toContain(mySecondLead);
      expect(visibleIds).not.toContain(otherLead);
    }
    const currentStats = await app.inject({
      url: '/stats/week',
      headers: owner,
    });
    expect(currentStats.statusCode).toBe(200);
    expect(currentStats.json()).toEqual(originalStats.json());
  });

  it('после обычного старта продолжает прежний рабочий диалог отдельно от демо', async () => {
    const trial = await createTrial();
    const workBefore = 'Когда можно записаться в студию?';
    const workAfter = 'Можно уточнить время записи?';
    expect((await bot.start()).json()).toEqual({ ok: true });
    bot.chat.mockResolvedValue(FAQ_REPLY);
    expect((await bot.send(workBefore)).json()).toMatchObject({
      reply: FAQ_TEXT,
    });
    expect((await bot.start(trial.code)).json()).toEqual(ACTIVATED);
    const trialLead = await submitTrialLead();

    expect((await bot.start()).json()).toEqual({ ok: true });
    expect(
      await bot.db.demoTrial.findUnique({ where: { id: trial.id } }),
    ).toMatchObject({ activeFor: null });
    expect((await getTrials(trial.headers)).json()).toMatchObject({
      connected: false,
      url: null,
      items: [{ id: trialLead }],
    });
    expect((await bot.send(workAfter)).json()).toMatchObject({
      reply: FAQ_TEXT,
    });
    const lastRequest = bot.chat.mock.lastCall?.[0];
    expect(lastRequest?.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ content: workBefore }),
      ]),
    );
    expect(lastRequest?.messages).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ content: TEST_LEAD_TEXT }),
      ]),
    );
    const detail = await getDetail(trialLead, trial.headers);
    expect(detail.statusCode).toBe(200);
  });

  it('не сбрасывает лимит сообщений при обычном старте и новой демосессии', async () => {
    const first = await createTrial();
    await activate(first.code);
    bot.chat.mockResolvedValue(FAQ_REPLY);
    for (let index = 0; index < DAILY_MESSAGE_LIMIT; index += 1) {
      expect((await bot.send(TEST_LEAD_TEXT)).json()).toMatchObject({
        reply: FAQ_TEXT,
      });
    }

    expect((await bot.start()).json()).toEqual({ ok: true });
    expect((await bot.send(TEST_LEAD_TEXT)).json()).toMatchObject({
      reply: ru.dailyLimitReply,
    });
    const second = await createTrial();
    expect((await bot.start(second.code)).json()).toEqual(ACTIVATED);
    expect((await bot.send(TEST_LEAD_TEXT)).json()).toMatchObject({
      reply: ru.dailyLimitReply,
    });
    expect(bot.chat).toHaveBeenCalledTimes(DAILY_MESSAGE_LIMIT);
    expect(await bot.getDailyUsage()).toEqual([{ count: DAILY_MESSAGE_LIMIT }]);
  });

  it('скрывает истёкшее демо и при адресной очистке сохраняет соседние данные', async () => {
    const used = await createTrial();
    const unused = await createTrial();
    const neighbor = await createTrial();
    await activate(used.code);
    const leadId = await submitTrialLead();
    expect((await bot.startNewLead()).statusCode).toBe(200);
    const secondLeadId = await submitTrialLead();
    expect(secondLeadId).not.toBe(leadId);
    const leadIds = [leadId, secondLeadId];
    const trial = await bot.db.demoTrial.findUniqueOrThrow({
      where: { id: used.id },
    });
    const { clientId } = trial;
    if (!clientId) throw new Error('В демо нет синтетического клиента');

    await bot.db.demoTrial.updateMany({
      where: { id: { in: [used.id, unused.id] } },
      data: { expiresAt: new Date(0) },
    });
    expect((await getTrials(used.headers)).json()).toEqual(EMPTY_TRIALS);
    expect((await getDetail(leadId, used.headers)).statusCode).toBe(404);
    expect((await getDetail(secondLeadId, used.headers)).statusCode).toBe(404);
    expect((await bot.start(unused.code)).json()).toEqual(INVALID_CODE);
    const beforeNew = bot.chat.mock.calls.length;
    expect((await bot.startNewLead()).json()).toEqual({
      reply: ru.trialExpired,
    });
    expect(bot.chat).toHaveBeenCalledTimes(beforeNew);

    const conversations = await bot.db.conversation.findMany({
      where: { clientId },
    });
    expect(conversations).toHaveLength(2);
    const conversationIds = conversations.map(({ id }) => id);
    expect(
      await bot.db.message.count({
        where: { conversationId: { in: conversationIds } },
      }),
    ).toBeGreaterThanOrEqual(4);

    await bot.start();
    bot.chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    const regular = (await bot.send(TEST_LEAD_TEXT)).json<{ leadId: string }>();
    expect(regular.leadId).toEqual(expect.any(String));

    await bot.db.demoTrial.update({
      where: { id: neighbor.id },
      data: { expiresAt: new Date(0) },
    });
    await purgeExpiredTrials(bot.db, [used.id, unused.id]);
    expect(
      await bot.db.demoTrial.count({
        where: { id: { in: [used.id, unused.id] } },
      }),
    ).toBe(0);
    expect(
      await bot.db.client.findUnique({ where: { id: clientId } }),
    ).toBeNull();
    expect(await bot.db.lead.count({ where: { id: { in: leadIds } } })).toBe(0);
    expect(await bot.db.conversation.count({ where: { clientId } })).toBe(0);
    expect(
      await bot.db.message.count({
        where: { conversationId: { in: conversationIds } },
      }),
    ).toBe(0);
    expect(
      await bot.db.demoTrial.findUnique({ where: { id: neighbor.id } }),
    ).not.toBeNull();
    expect(
      await bot.db.lead.findUnique({ where: { id: regular.leadId } }),
    ).toMatchObject({ isDemo: false });
    expect(await bot.getMessages()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: TEST_LEAD_TEXT }),
      ]),
    );
  });

  describe('возврат из персонального демо в рабочий чат', () => {
    it('после очистки демо и /start продолжает прежнюю рабочую заявку', async () => {
      const trial = await createTrial();
      await bot.start();
      bot.chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
      expect((await bot.send(TEST_LEAD_TEXT)).statusCode).toBe(200);
      const [workLead] = await bot.getLeads();
      const workHistory = await bot.getMessages();
      expect(workHistory).toHaveLength(2);
      expect((await bot.start(trial.code)).json()).toEqual(ACTIVATED);
      const trialLead = await submitTrialLead();

      await bot.db.demoTrial.update({
        where: { id: trial.id },
        data: { expiresAt: new Date(0) },
      });
      await purgeExpiredTrials(bot.db, [trial.id]);
      expect(
        await bot.db.lead.findUnique({ where: { id: trialLead } }),
      ).toBeNull();
      const followUp = 'Можно уточнить время для рабочего ремонта?';
      expect((await bot.send(followUp)).json()).toMatchObject({
        reply: ru.trialExpired,
        leadId: null,
      });
      expect(await bot.getMessages()).toEqual(workHistory);

      expect((await bot.start()).json()).toEqual({ ok: true });
      expect((await bot.send(followUp)).json()).toMatchObject({
        reply: ru.leadSupplementReply,
        leadId: workLead.id,
      });
      expect(await bot.getLeads()).toEqual([workLead]);
      expect(await bot.getMessages()).toMatchObject([
        ...workHistory,
        {
          conversationId: workLead.conversationId,
          from: 'client',
          text: followUp,
        },
        {
          conversationId: workLead.conversationId,
          from: 'studio',
          text: ru.leadSupplementReply,
        },
      ]);
      expect(bot.chat).toHaveBeenCalledTimes(2);
    });

    it('выходит из демо только после успешной проверки обычного приглашения', async () => {
      const trial = await createTrial();
      const expired = await bot.createInvite();
      await bot.db.invite.update({
        where: { code: expired },
        data: { expiresAt: new Date(0) },
      });
      const exhausted = await bot.createInvite();
      expect((await bot.start(exhausted, testTelegramId())).json()).toEqual({
        ok: true,
      });
      const valid = await bot.createInvite();
      await activate(trial.code);
      const { activeFor } = await bot.db.demoTrial.findUniqueOrThrow({
        where: { id: trial.id },
      });
      expect(activeFor).toEqual(expect.any(String));

      for (const [code, reason] of [
        [randomUUID(), 'invalid'],
        [expired, 'expired'],
        [exhausted, 'exhausted'],
      ]) {
        const response = await bot.start(code);
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ ok: false, reason });
        expect(
          await bot.db.demoTrial.findUnique({ where: { id: trial.id } }),
        ).toMatchObject({ activeFor });
      }

      const trialLead = await submitTrialLead();
      expect(await bot.getLeads()).toEqual([]);
      expect((await bot.start(valid)).json()).toEqual({ ok: true });
      expect(
        await bot.db.invite.findUniqueOrThrow({ where: { code: valid } }),
      ).toMatchObject({ uses: 0 });
      expect(
        await bot.db.demoTrial.findUnique({ where: { id: trial.id } }),
      ).toMatchObject({ activeFor: null });
      bot.chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
      const workLead = (await bot.send(TEST_LEAD_TEXT)).json<{
        leadId: string;
      }>();
      expect(workLead.leadId).toEqual(expect.any(String));
      expect(workLead.leadId).not.toBe(trialLead);
      expect(await bot.getLeads()).toMatchObject([
        { id: workLead.leadId, isDemo: false },
      ]);
    });
  });
});
