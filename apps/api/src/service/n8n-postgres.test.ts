import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { processOutbox } from '../integrations/n8n/outbox.js';
import {
  botTestConfig,
  TEST_LEAD_TEXT,
  TEST_SAVE_LEAD,
} from '../test/bot-fixtures.js';
import {
  createDeferred,
  describePostgres,
  testUpdateId,
  useBotPostgres,
} from '../test/bot-postgres-fixtures.js';
import {
  TEST_N8N_HEADERS,
  TEST_N8N_TOKEN,
  TEST_OUTBOX_INTERVAL_MS,
  TEST_REMINDER_HOURS,
  TEST_WEBHOOK_URL,
} from '../test/n8n-fixtures.js';
import { TEST_PANEL_PASSWORD } from '../test/panel-fixtures.js';

const WEBHOOK = { webhookUrl: TEST_WEBHOOK_URL, serviceToken: TEST_N8N_TOKEN };
const TEST_DELIVERY_TIME = new Date('2000-01-01T00:00:00.000Z');

describePostgres('Outbox и напоминания в PostgreSQL', () => {
  beforeEach(() => {
    vi.stubEnv('BOT_SERVICE_TOKEN', '');
    vi.stubEnv('N8N_SERVICE_TOKEN', '');
  });
  const bot = useBotPostgres();

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const saveLead = async () => {
    await bot.allowClient();
    bot.chat.mockResolvedValueOnce(TEST_SAVE_LEAD);
    const updateId = testUpdateId();
    expect((await bot.send(TEST_LEAD_TEXT, updateId)).statusCode).toBe(200);
    expect((await bot.send(TEST_LEAD_TEXT, updateId)).statusCode).toBe(200);
    expect((await bot.send('Уточнение к тестовой заявке')).statusCode).toBe(
      200,
    );
    const leads = await bot.getLeads();
    expect(leads).toHaveLength(1);
    return leads[0];
  };

  const fetchWebhooks = () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  const sentStatuses = (
    fetch: ReturnType<typeof fetchWebhooks>,
    leadId: string,
  ) =>
    fetch.mock.calls.map(([, request]) => {
      expect(new Headers(request?.headers).get('idempotency-key')).toBe(leadId);
      const body = JSON.parse(String(request?.body));
      expect(body.leadId).toBe(leadId);
      return body.status;
    });

  const loginToPanel = async (panel: ReturnType<typeof createApp>) => {
    const login = await panel.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { password: TEST_PANEL_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const [cookie] = login.cookies;
    return { [cookie.name]: cookie.value };
  };

  it.each([
    ['Telegram', 'taken'],
    ['панель', 'rejected'],
  ] as const)(
    '%s сбрасывает Outbox при смене статуса и повторяет доставку после отказа n8n',
    async (source, status) => {
      const lead = await saveLead();
      const where = { leadId: lead.id };
      await bot.db.outbox.update({
        where,
        data: {
          attempts: 4,
          deliveredAt: TEST_DELIVERY_TIME,
          nextAttemptAt: new Date('2000-01-02T00:00:00.000Z'),
        },
      });
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(TEST_DELIVERY_TIME);
      const panel =
        source === 'панель'
          ? createApp({
              panel: {
                db: bot.db,
                ownerPassword: TEST_PANEL_PASSWORD,
                sessionSecret: 'synthetic-n8n-panel-session-secret',
              },
            })
          : undefined;

      try {
        const cookies = panel && (await loginToPanel(panel));
        const changeStatus = () =>
          panel
            ? panel.inject({
                method: 'PATCH',
                url: `/leads/${lead.id}/status`,
                cookies,
                payload: { status },
              })
            : bot.changeLeadStatus(lead.id, status);
        const fetch = fetchWebhooks()
          .mockResolvedValueOnce(new Response(null, { status: 500 }))
          .mockResolvedValueOnce(new Response(null, { status: 200 }));

        const changed = await changeStatus();
        expect(changed.statusCode).toBe(200);
        expect(changed.json()).toMatchObject({ lead: { id: lead.id, status } });
        expect(await bot.db.outbox.findUniqueOrThrow({ where })).toMatchObject({
          deliveredAt: null,
          attempts: 0,
          nextAttemptAt: TEST_DELIVERY_TIME,
        });

        await processOutbox(bot.db, WEBHOOK, TEST_DELIVERY_TIME);
        const failed = await bot.db.outbox.findUniqueOrThrow({ where });
        expect(failed).toMatchObject({ attempts: 1, deliveredAt: null });
        const conflict = await changeStatus();
        expect(conflict.statusCode).toBe(409);
        expect(conflict.json()).toEqual({ status });
        expect(await bot.db.outbox.findUniqueOrThrow({ where })).toEqual(
          failed,
        );
        expect(await bot.getLeads()).toMatchObject([{ id: lead.id, status }]);
        await processOutbox(bot.db, WEBHOOK, TEST_DELIVERY_TIME);
        expect(fetch).toHaveBeenCalledTimes(1);

        await processOutbox(bot.db, WEBHOOK, failed.nextAttemptAt);
        expect(await bot.db.outbox.findUniqueOrThrow({ where })).toMatchObject({
          attempts: 2,
          deliveredAt: expect.any(Date),
        });
        expect(sentStatuses(fetch, lead.id)).toEqual([status, status]);
      } finally {
        await panel?.close();
      }
    },
  );

  it.each([
    { reverseOrder: false, lostResponse: false },
    { reverseOrder: true, lostResponse: false },
    { reverseOrder: true, lostResponse: true },
  ])(
    'доставляет итоговый статус при смене во время отправки %j',
    async ({ reverseOrder, lostResponse }) => {
      const lead = await saveLead();
      const where = { leadId: lead.id };
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(TEST_DELIVERY_TIME);
      await bot.db.outbox.update({
        where,
        data: { nextAttemptAt: TEST_DELIVERY_TIME },
      });
      const written: string[] = [];
      const started = createDeferred();
      const releaseResponse = createDeferred();
      const fetch = fetchWebhooks().mockImplementation(async (_url, init) => {
        const { status } = JSON.parse(String(init?.body));
        if (status === 'new') {
          started.release();
          await releaseResponse.promise;
        }
        written.push(status);
        if (status === 'new' && lostResponse) throw new Error('Ответ потерян');
        return new Response(null, { status: 200 });
      });

      const sending = processOutbox(bot.db, WEBHOOK, TEST_DELIVERY_TIME);
      const waitForSend = Promise.race([started.promise, sending]);
      try {
        await waitForSend;
        expect(sentStatuses(fetch, lead.id)).toEqual(['new']);
        expect((await bot.changeLeadStatus(lead.id, 'taken')).statusCode).toBe(
          200,
        );
        if (reverseOrder) {
          await processOutbox(bot.db, WEBHOOK, TEST_DELIVERY_TIME);
          expect(written).toEqual(['taken']);
        }
      } finally {
        releaseResponse.release();
        await sending;
      }

      expect(await bot.db.outbox.findUniqueOrThrow({ where })).toMatchObject({
        deliveredAt: null,
        attempts: 0,
        nextAttemptAt: TEST_DELIVERY_TIME,
      });
      await processOutbox(bot.db, WEBHOOK, TEST_DELIVERY_TIME);
      expect(sentStatuses(fetch, lead.id)).toEqual(
        reverseOrder ? ['new', 'taken', 'taken'] : ['new', 'taken'],
      );
      expect(written.at(-1)).toBe('taken');
      expect(await bot.db.outbox.findUniqueOrThrow({ where })).toMatchObject({
        deliveredAt: expect.any(Date),
        attempts: 1,
      });
    },
  );

  it('откатывает смену статуса, если Outbox не удалось сбросить', async () => {
    const lead = await saveLead();
    const where = { leadId: lead.id };
    const before = await bot.db.outbox.findUniqueOrThrow({ where });
    const transact = bot.db.$transaction.bind(bot.db);
    vi.spyOn(bot.db, '$transaction').mockImplementationOnce((run) =>
      transact(async (tx) => {
        const failure = new Error('Синтетический отказ записи Outbox');
        const updateMany = vi
          .spyOn(tx.outbox, 'updateMany')
          .mockRejectedValueOnce(failure);
        const update = vi
          .spyOn(tx.outbox, 'update')
          .mockRejectedValueOnce(failure);
        try {
          return await run(tx);
        } finally {
          updateMany.mockRestore();
          update.mockRestore();
        }
      }),
    );

    expect((await bot.changeLeadStatus(lead.id, 'taken')).statusCode).toBe(500);
    expect(await bot.getLeads()).toEqual([lead]);
    expect(await bot.db.outbox.findUniqueOrThrow({ where })).toEqual(before);
  });

  it('хранит одну запись Outbox при повторе и дополнении, сохраняет заявку при 500 и подтверждает повтор', async () => {
    const lead = await saveLead();
    const where = { leadId: lead.id };
    const row = await bot.db.outbox.findUniqueOrThrow({ where });
    expect(row).toMatchObject({ attempts: 0, deliveredAt: null });

    // A historical due time scopes the worker runs to the entry created by this test.
    const now = new Date('2000-01-01T00:00:00.000Z');
    const firstTick = new Date('2000-01-01T00:00:00.250Z');
    const nextTick = new Date(now.getTime() + TEST_OUTBOX_INTERVAL_MS);
    await bot.db.outbox.update({ where, data: { nextAttemptAt: now } });
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const options = {
      webhookUrl: TEST_WEBHOOK_URL,
      serviceToken: TEST_N8N_TOKEN,
    };

    await processOutbox(bot.db, options, firstTick);
    expect(await bot.db.outbox.findUniqueOrThrow({ where })).toMatchObject({
      attempts: 1,
      deliveredAt: null,
    });
    expect(await bot.getLeads()).toEqual([lead]);

    await processOutbox(bot.db, options, firstTick);
    expect(fetch).toHaveBeenCalledTimes(1);

    await processOutbox(bot.db, options, nextTick);
    expect(await bot.db.outbox.findUniqueOrThrow({ where })).toMatchObject({
      attempts: 2,
      deliveredAt: expect.any(Date),
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(
      fetch.mock.calls.map(([, request]) =>
        new Headers(request?.headers).get('idempotency-key'),
      ),
    ).toEqual([lead.id, lead.id]);
  });

  it('учитывает рабочие часы и сохраняет обе первые отметки при повторе отправки', async () => {
    const lead = await saveLead();
    const where = { id: lead.id };
    await bot.db.lead.update({
      where,
      data: { createdAt: new Date('2026-12-11T16:00:00.000Z') },
    });
    const app = createApp({
      n8n: {
        db: bot.db,
        config: botTestConfig,
        serviceToken: TEST_N8N_TOKEN,
        reminderAfterWorkingHours: TEST_REMINDER_HOURS,
      },
    });
    const due = async () => {
      const response = await app.inject({
        method: 'GET',
        url: `/n8n/reminders/due?leadId=${lead.id}`,
        headers: TEST_N8N_HEADERS,
      });
      expect(response.statusCode).toBe(200);
      return response.json();
    };
    const sent = async (query = '') => {
      const response = await app.inject({
        method: 'POST',
        url: `/n8n/reminders/${lead.id}/sent${query}`,
        headers: TEST_N8N_HEADERS,
      });
      expect(response.statusCode).toBe(204);
    };
    const item = { leadId: lead.id, clientTelegramId: bot.telegramId };

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-11T17:59:59.000Z'));
      expect(await due()).toEqual({ items: [] });
      vi.setSystemTime(new Date('2026-12-11T18:00:00.000Z'));
      expect(await due()).toEqual({ items: [] });

      const openedAt = new Date('2026-12-12T06:00:00.000Z');
      vi.setSystemTime(openedAt);
      expect(await due()).toEqual({
        items: [{ ...item, ownerNotified: false }],
      });
      await sent('?recipient=owner');
      expect(await due()).toEqual({
        items: [{ ...item, ownerNotified: true }],
      });

      const clientSentAt = new Date('2026-12-12T06:01:00.000Z');
      vi.setSystemTime(clientSentAt);
      await sent('?recipient=owner');
      await sent();
      expect(await due()).toEqual({ items: [] });

      vi.setSystemTime(new Date('2026-12-12T06:02:00.000Z'));
      await sent();
      expect(await bot.db.lead.findUniqueOrThrow({ where })).toMatchObject({
        ownerReminderSentAt: openedAt,
        reminderSentAt: clientSentAt,
      });
    } finally {
      await app.close();
    }
  });
});
