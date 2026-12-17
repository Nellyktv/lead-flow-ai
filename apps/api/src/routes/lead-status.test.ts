import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { createDb } from '../db.js';
import {
  botTestConfig,
  TEST_AUTH_HEADERS,
  TEST_OWNER_ID,
  TEST_SERVICE_TOKEN,
} from '../test/bot-fixtures.js';
import { LEAD, TELEGRAM_ID } from '../test/conversation-fixture.js';

const STATUS_PATH = `/bot/leads/${LEAD.id}/status`;
const REQUEST = { actorTelegramId: TEST_OWNER_ID, status: 'taken' };
const INVALID_HEADERS: Record<string, string>[] = [
  {},
  { 'x-service-token': '' },
  { 'x-service-token': 'wrong' },
];

describe('изменение статуса заявки через API бота', () => {
  let app: ReturnType<typeof createApp>;
  let db: ReturnType<typeof createDb>;

  beforeEach(() => {
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    vi.spyOn(db, '$transaction').mockImplementation((run) => run(db));
    vi.spyOn(db.outbox, 'updateMany').mockResolvedValue({ count: 1 });
    vi.spyOn(db.lead, 'updateMany').mockResolvedValue({ count: 0 });
    vi.spyOn(db.lead, 'findUnique').mockResolvedValue(null);
    app = createApp({
      bot: {
        db,
        config: botTestConfig,
        llm: { chat: vi.fn() },
        serviceToken: TEST_SERVICE_TOKEN,
        ownerTelegramId: TEST_OWNER_ID,
      },
    });
  });

  afterEach(async () => {
    await app.close();
    await db.$disconnect();
    vi.restoreAllMocks();
  });

  const change = (
    url = STATUS_PATH,
    payload: object = REQUEST,
    headers: Record<string, string> = TEST_AUTH_HEADERS,
  ) => app.inject({ method: 'PATCH', url, payload, headers });

  it.each(INVALID_HEADERS)('требует сервисный токен (%j)', async (headers) => {
    const response = await change(STATUS_PATH, REQUEST, headers);

    expect(response.statusCode).toBe(401);
    expect(db.lead.updateMany).not.toHaveBeenCalled();
    expect(db.lead.findUnique).not.toHaveBeenCalled();
  });

  it('отказывает другому пользователю с верным сервисным токеном', async () => {
    const response = await change(STATUS_PATH, {
      ...REQUEST,
      actorTelegramId: TELEGRAM_ID,
    });

    expect(response.statusCode).toBe(403);
    expect(db.lead.updateMany).not.toHaveBeenCalled();
    expect(db.lead.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['/bot/leads/invalid/status', REQUEST],
    [STATUS_PATH, { ...REQUEST, status: 'new' }],
    [STATUS_PATH, { ...REQUEST, actorTelegramId: 'invalid' }],
  ] as const)('отклоняет неверные параметры (%s %j)', async (url, payload) => {
    const response = await change(url, payload);

    expect(response.statusCode).toBe(400);
    expect(db.lead.updateMany).not.toHaveBeenCalled();
    expect(db.lead.findUnique).not.toHaveBeenCalled();
  });

  it.each(['taken', 'rejected'] as const)(
    'атомарно меняет статус новой заявки на %s',
    async (status) => {
      vi.mocked(db.lead.updateMany).mockResolvedValueOnce({ count: 1 });
      vi.mocked(db.lead.findUnique).mockResolvedValueOnce({ ...LEAD, status });

      const response = await change(STATUS_PATH, { ...REQUEST, status });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ lead: { id: LEAD.id, status } });
      expect(db.$transaction).toHaveBeenCalledOnce();
      expect(db.outbox.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { leadId: LEAD.id },
        data: {
          deliveredAt: null,
          attempts: 0,
          nextAttemptAt: expect.any(Date),
        },
      });
      expect(db.lead.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { id: LEAD.id, status: 'new', isDemo: false },
        data: { status },
      });
    },
  );

  it.each(['taken', 'rejected'] as const)(
    'возвращает 409 с текущим статусом %s',
    async (status) => {
      vi.mocked(db.lead.findUnique).mockResolvedValueOnce({ ...LEAD, status });

      const response = await change();

      expect(response.statusCode).toBe(409);
      expect(db.outbox.updateMany).not.toHaveBeenCalled();
      expect(response.json()).toMatchObject({ status });
    },
  );

  it('возвращает 404 для неизвестной заявки с корректным CUID', async () => {
    const response = await change();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not_found' });
  });
});
