import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import * as database from '../db.js';
import { botTestConfig, TEST_LEAD_FIELDS } from '../test/bot-fixtures.js';
import { LEAD, TELEGRAM_ID } from '../test/conversation-fixture.js';
import {
  TEST_N8N_HEADERS,
  TEST_N8N_TOKEN,
  TEST_REMINDER_HOURS,
} from '../test/n8n-fixtures.js';
const DUE_URL = '/n8n/reminders/due';
const SENT_URL = `/n8n/reminders/${LEAD.id}/sent`;
const DAILY_URL = '/n8n/stats/daily';

const createN8nTestApp = (db: ReturnType<typeof database.createDb>) =>
  createApp({
    n8n: {
      db,
      config: botTestConfig,
      serviceToken: TEST_N8N_TOKEN,
      reminderAfterWorkingHours: TEST_REMINDER_HOURS,
    },
  });

describe('маршруты n8n', () => {
  let db: ReturnType<typeof database.createDb>;
  let app: ReturnType<typeof createN8nTestApp>;

  beforeEach(() => {
    vi.stubEnv('BOT_SERVICE_TOKEN', '');
    vi.useFakeTimers({ toFake: ['Date'] });
    db = database.createDb('postgresql://test:test@127.0.0.1:1/unused');
    app = createN8nTestApp(db);
  });

  afterEach(async () => {
    await app.close();
    await db.$disconnect();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    { method: 'GET', url: DUE_URL, headers: undefined },
    { method: 'POST', url: SENT_URL, headers: { 'x-service-token': '' } },
    {
      method: 'GET',
      url: `${DAILY_URL}?date=2026-12-11`,
      headers: { 'x-service-token': 'x'.repeat(TEST_N8N_TOKEN.length) },
    },
  ] as const)(
    'возвращает 401 для $method $url без действующего токена',
    async (request) => {
      const response = await app.inject(request);

      expect(response.statusCode).toBe(401);
    },
  );

  it.each(['', '   '])(
    'оставляет маршруты выключенными с токеном %j',
    async (serviceToken) => {
      vi.stubEnv('N8N_SERVICE_TOKEN', serviceToken);
      const getDb = vi.spyOn(database, 'getDb');
      const disabledApp = createApp();
      try {
        const response = await disabledApp.inject({
          method: 'GET',
          url: DUE_URL,
          headers: TEST_N8N_HEADERS,
        });
        expect(response.statusCode).toBe(404);
        expect(getDb).not.toHaveBeenCalled();
      } finally {
        await disabledApp.close();
      }
    },
  );

  it('выдаёт только идентификаторы просроченной заявки и клиента', async () => {
    vi.setSystemTime(new Date('2026-12-12T06:00:00.000Z'));
    const item = {
      ...LEAD,
      createdAt: new Date('2026-12-11T16:00:00.000Z'),
      conversation: { client: { telegramId: TELEGRAM_ID } },
    };
    const findDue = vi.spyOn(db.lead, 'findMany').mockResolvedValue([item]);

    const response = await app.inject({
      method: 'GET',
      url: `${DUE_URL}?leadId=${LEAD.id}`,
      headers: TEST_N8N_HEADERS,
    });
    expect(response.statusCode).toBe(200);
    expect(findDue).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: LEAD.id,
          status: 'new',
          reminderSentAt: null,
        }),
      }),
    );
    expect(response.json()).toEqual({
      items: [
        {
          leadId: LEAD.id,
          clientTelegramId: TELEGRAM_ID,
          ownerNotified: false,
        },
      ],
    });
  });

  it('вне рабочих часов возвращает пустой список без чтения заявок', async () => {
    vi.setSystemTime(new Date('2026-12-11T18:00:00.000Z'));
    const findLeads = vi.spyOn(db.lead, 'findMany').mockResolvedValue([]);

    const response = await app.inject({
      method: 'GET',
      url: DUE_URL,
      headers: TEST_N8N_HEADERS,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [] });
    expect(findLeads).not.toHaveBeenCalled();
  });

  it('принимает отметку отправки и возвращает 404 для неизвестной заявки', async () => {
    vi.spyOn(db.lead, 'updateMany')
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    vi.spyOn(db.lead, 'findUnique').mockResolvedValue(null);

    const send = () =>
      app.inject({ method: 'POST', url: SENT_URL, headers: TEST_N8N_HEADERS });
    expect((await send()).statusCode).toBe(204);
    expect((await send()).statusCode).toBe(404);
  });

  it('ставит отдельную отметку владелице и возвращает 409 для обработанной заявки', async () => {
    const sentAt = new Date('2026-12-12T06:00:00.000Z');
    vi.setSystemTime(sentAt);
    const update = vi
      .spyOn(db.lead, 'updateMany')
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    vi.spyOn(db.lead, 'findUnique').mockResolvedValue({
      ...LEAD,
      status: 'taken',
    });

    const first = await app.inject({
      method: 'POST',
      url: `${SENT_URL}?recipient=owner`,
      headers: TEST_N8N_HEADERS,
    });
    const conflict = await app.inject({
      method: 'POST',
      url: SENT_URL,
      headers: TEST_N8N_HEADERS,
    });

    expect(first.statusCode).toBe(204);
    expect(update).toHaveBeenNthCalledWith(1, {
      where: {
        id: LEAD.id,
        status: 'new',
        reminderSentAt: null,
        ownerReminderSentAt: null,
      },
      data: { ownerReminderSentAt: sentAt },
    });
    expect(conflict.statusCode).toBe(409);
  });

  it('возвращает 400 для некорректного ID заявки', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/n8n/reminders/invalid-id/sent',
      headers: TEST_N8N_HEADERS,
    });

    expect(response.statusCode).toBe(400);
  });

  it('возвращает нулевую сводку за локальные календарные сутки', async () => {
    const findLeads = vi.spyOn(db.lead, 'findMany').mockResolvedValue([]);
    const response = await app.inject({
      method: 'GET',
      url: `${DAILY_URL}?date=2026-12-11`,
      headers: TEST_N8N_HEADERS,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      total: 0,
      taken: 0,
      rejected: 0,
      topServices: [],
    });
    expect(findLeads).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isDemo: false,
          createdAt: {
            gte: new Date('2026-12-10T21:00:00.000Z'),
            lt: new Date('2026-12-11T21:00:00.000Z'),
          },
        },
      }),
    );
  });

  it('группирует услуги и считает статусы, исключая демо-заявки', async () => {
    const mockLead = { ...LEAD, fields: TEST_LEAD_FIELDS };
    const leads = [
      mockLead,
      { ...mockLead, status: 'taken' as const },
      {
        ...mockLead,
        status: 'rejected' as const,
        fields: { service: 'unknown' },
      },
      { ...mockLead, status: 'taken' as const, isDemo: true },
    ];
    vi.spyOn(db.lead, 'findMany').mockImplementation(
      ({ where } = {}) =>
        Promise.resolve(
          leads.filter(
            ({ isDemo }) =>
              where?.isDemo === undefined || where.isDemo === isDemo,
          ),
        ) as ReturnType<typeof db.lead.findMany>,
    );
    const service = botTestConfig.services.find(
      ({ key }) => key === TEST_LEAD_FIELDS.service,
    );
    const response = await app.inject({
      method: 'GET',
      url: `${DAILY_URL}?date=2026-12-11`,
      headers: TEST_N8N_HEADERS,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      total: 3,
      taken: 1,
      rejected: 1,
      topServices: [{ service: service?.key, title: service?.title, count: 2 }],
    });
  });

  it.each(['', '?date=11-12-2026', '?date=2026-02-30'])(
    'отклоняет дату сводки %j',
    async (query) => {
      const response = await app.inject({
        method: 'GET',
        url: DAILY_URL + query,
        headers: TEST_N8N_HEADERS,
      });

      expect(response.statusCode).toBe(400);
    },
  );
});
