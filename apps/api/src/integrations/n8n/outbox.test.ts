import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { createDb } from '../../db.js';
import { botTestConfig, TEST_LEAD_FIELDS } from '../../test/bot-fixtures.js';
import { LEAD } from '../../test/conversation-fixture.js';
import {
  TEST_N8N_TOKEN,
  TEST_OUTBOX_INTERVAL_MS,
  TEST_REMINDER_HOURS,
  TEST_WEBHOOK_URL,
} from '../../test/n8n-fixtures.js';
import { processOutbox } from './outbox.js';

const CREATED_AT = new Date('2026-12-11T06:00:00.000Z');
const ENTRY = {
  leadId: LEAD.id,
  attempts: 0,
  nextAttemptAt: CREATED_AT,
  deliveredAt: null,
  lead: {
    fields: TEST_LEAD_FIELDS,
    createdAt: CREATED_AT,
    status: LEAD.status,
  },
};

const requestOptions = {
  webhookUrl: TEST_WEBHOOK_URL,
  serviceToken: TEST_N8N_TOKEN,
};

describe('доставка Outbox', () => {
  let db: ReturnType<typeof createDb>;
  const fetch = vi.fn<typeof globalThis.fetch>();

  beforeEach(() => {
    vi.stubEnv('BOT_SERVICE_TOKEN', '');
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    fetch.mockReset();
    vi.stubGlobal('fetch', fetch);
  });

  afterEach(async () => {
    await db.$disconnect();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('повторяет вебхук после 500 на ближайшем тике с прежним ключом', async () => {
    const firstTick = new Date('2026-12-11T06:00:00.250Z');
    const nextTick = new Date('2026-12-11T06:01:00.000Z');
    const retryAt = new Date('2026-12-11T06:00:59.250Z');
    const read = vi
      .spyOn(db.outbox, 'findMany')
      .mockResolvedValueOnce([ENTRY])
      .mockResolvedValueOnce([
        { ...ENTRY, attempts: 1, nextAttemptAt: retryAt },
      ]);
    const update = vi
      .spyOn(db.outbox, 'updateMany')
      .mockResolvedValue({ count: 1 });
    fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    fetch.mockResolvedValueOnce(new Response(null, { status: 200 }));

    await processOutbox(db, requestOptions, firstTick);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ nextAttemptAt: retryAt }),
      }),
    );

    await processOutbox(db, requestOptions, nextTick);
    expect(read).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ nextAttemptAt: { lte: nextTick } }),
      }),
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toBe(TEST_WEBHOOK_URL);
      expect(init?.method).toBe('POST');
      expect(init?.redirect).toBe('error');
      const headers = new Headers(init?.headers);
      expect(headers.get('idempotency-key')).toBe(LEAD.id);
      expect(headers.get('x-service-token')).toBe(TEST_N8N_TOKEN);
      expect(JSON.parse(String(init?.body))).toEqual({
        event: 'lead.created',
        status: 'new',
        leadId: LEAD.id,
        fields: TEST_LEAD_FIELDS,
        createdAt: CREATED_AT.toISOString(),
      });
    }
    expect(update).toHaveBeenCalledTimes(4);
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          leadId: LEAD.id,
          lead: expect.objectContaining({ status: 'new' }),
        }),
        data: expect.objectContaining({ deliveredAt: expect.any(Date) }),
      }),
    );
  });

  it('при сетевой ошибке учитывает последнюю попытку и не проверяет доставку снова', async () => {
    const update = vi
      .spyOn(db.outbox, 'updateMany')
      .mockResolvedValue({ count: 1 });
    const read = vi
      .spyOn(db.outbox, 'findMany')
      .mockResolvedValueOnce([{ ...ENTRY, attempts: 9 }])
      .mockResolvedValueOnce([]);
    fetch.mockRejectedValueOnce(new TypeError('Тестовый сетевой сбой'));

    await processOutbox(db, requestOptions, CREATED_AT);
    await processOutbox(
      db,
      requestOptions,
      new Date('2026-12-11T06:01:00.000Z'),
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith({
      where: {
        leadId: LEAD.id,
        lead: { isDemo: false, status: { not: 'new' } },
        attempts: { gt: 0 },
      },
      data: { deliveredAt: null, attempts: 0, nextAttemptAt: expect.any(Date) },
    });
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ attempts: { lt: 10 } }),
      }),
    );
  });

  it('не отправляет вебхук, если запись уже забрал другой обработчик', async () => {
    vi.spyOn(db.outbox, 'findMany').mockResolvedValue([ENTRY]);
    vi.spyOn(db.outbox, 'updateMany').mockResolvedValue({ count: 0 });

    await processOutbox(db, requestOptions, CREATED_AT);

    expect(fetch).not.toHaveBeenCalled();
  });

  it('проверяет очередь раз в минуту и снимает таймер при закрытии API', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const read = vi.spyOn(db.outbox, 'findMany').mockResolvedValue([]);
    const app = createApp({
      n8n: {
        ...requestOptions,
        db,
        config: botTestConfig,
        reminderAfterWorkingHours: TEST_REMINDER_HOURS,
      },
    });

    try {
      await app.ready();
      const beforeTick = read.mock.calls.length;
      await vi.advanceTimersByTimeAsync(TEST_OUTBOX_INTERVAL_MS);
      expect(read).toHaveBeenCalledTimes(beforeTick + 1);

      await app.close();
      await vi.advanceTimersByTimeAsync(TEST_OUTBOX_INTERVAL_MS);
      expect(read).toHaveBeenCalledTimes(beforeTick + 1);
    } finally {
      await app.close();
      vi.useRealTimers();
    }
  });
});
