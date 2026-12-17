import { randomInt } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  vi,
} from 'vitest';
import { createApp } from '../app.js';
import { createDb } from '../db.js';
import type { LlmClient } from '../integrations/llm/index.js';
import {
  botTestConfig,
  TEST_AUTH_HEADERS,
  TEST_OWNER_ID,
  TEST_SERVICE_TOKEN,
} from './bot-fixtures.js';

export const describePostgres = describe.runIf(
  process.env.RUN_DB_TESTS === '1',
);
export const testUpdateId = () =>
  randomInt(100_000_000_000_000, 200_000_000_000_000);
export const testTelegramId = () => String(testUpdateId());

export const createDeferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

export const useBotPostgres = () => {
  let db: ReturnType<typeof createDb>;
  let app: ReturnType<typeof createApp>;
  let telegramId: string;
  const inviteCodes = new Set<string>();
  const publicClients = new Set<string>();
  const chat = vi.fn<LlmClient['chat']>();

  beforeAll(() => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('Для RUN_DB_TESTS=1 задайте DATABASE_URL');
    db = createDb(url);
  });

  beforeEach(() => {
    telegramId = testTelegramId();
    chat.mockReset();
    app = createApp({
      bot: {
        db,
        llm: { chat },
        config: botTestConfig,
        serviceToken: TEST_SERVICE_TOKEN,
        ownerTelegramId: TEST_OWNER_ID,
      },
    });
  });

  afterEach(async () => {
    await app?.close();
    vi.restoreAllMocks();
    if (!inviteCodes.size && !publicClients.size) return;
    const code = { in: [...inviteCodes] };
    const client = {
      OR: [
        { invite: { code } },
        { telegramId: { in: [...publicClients] }, inviteId: null },
        { telegramId: 'lead-flow:model-usage' },
      ],
    };
    const conversation = { client };
    await db.$transaction([
      db.lead.deleteMany({ where: { conversation } }),
      db.message.deleteMany({ where: { conversation } }),
      db.dailyUsage.deleteMany({ where: { client } }),
      db.conversation.deleteMany({ where: { client } }),
      db.client.deleteMany({ where: client }),
      db.invite.deleteMany({ where: { code } }),
    ]);
    inviteCodes.clear();
    publicClients.clear();
  });

  afterAll(async () => {
    await db?.$disconnect();
  });

  const post = (url: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url, headers: TEST_AUTH_HEADERS, payload });

  const start = (code?: string, id = telegramId) => {
    if (code === undefined) publicClients.add(id);
    return post('/bot/start', { telegramId: id, code });
  };

  const send = (text: string, updateId = testUpdateId(), id = telegramId) =>
    post('/bot/messages', { telegramId: id, text, updateId });

  const startNewLead = (id = telegramId, updateId?: number) =>
    post('/bot/leads/new', { telegramId: id, updateId });

  const changeLeadStatus = (leadId: string, status: 'taken' | 'rejected') =>
    app.inject({
      method: 'PATCH',
      url: `/bot/leads/${leadId}/status`,
      headers: TEST_AUTH_HEADERS,
      payload: { status, actorTelegramId: TEST_OWNER_ID },
    });

  const createInvite = async (maxUses = 1) => {
    const response = await post('/bot/invites', {
      ownerTelegramId: TEST_OWNER_ID,
      maxUses,
      days: 1,
    });
    expect(response.statusCode).toBe(200);
    const { code } = response.json<{ code: string }>();
    expect(code).toEqual(expect.any(String));
    inviteCodes.add(code);
    return code;
  };

  const allowClient = async () => {
    const code = await createInvite();
    expect((await start(code)).json()).toEqual({ ok: true });
    return code;
  };

  const getMessages = () =>
    db.message.findMany({
      where: { conversation: { client: { telegramId } } },
      orderBy: { id: 'asc' },
    });

  const getLeads = () =>
    db.lead.findMany({
      where: { conversation: { client: { telegramId } } },
    });

  const getDailyUsage = (id = telegramId) =>
    db.dailyUsage.findMany({
      where: { client: { telegramId: id } },
      select: { count: true },
    });

  return {
    get db() {
      return db;
    },
    get telegramId() {
      return telegramId;
    },
    chat,
    inviteCodes,
    start,
    send,
    startNewLead,
    changeLeadStatus,
    createInvite,
    allowClient,
    getMessages,
    getLeads,
    getDailyUsage,
  };
};
