import { afterEach, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { processOutbox } from '../integrations/n8n/outbox.js';
import {
  botTestConfig,
  TEST_LEAD_TEXT,
  TEST_SAVE_LEAD,
} from '../test/bot-fixtures.js';
import {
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

describePostgres('Outbox и напоминания в PostgreSQL', () => {
  const bot = useBotPostgres();

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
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
