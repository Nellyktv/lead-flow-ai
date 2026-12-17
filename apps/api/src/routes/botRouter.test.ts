import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { createDb } from '../db.js';
import type { LlmClient } from '../integrations/llm/index.js';
import * as conversationService from '../service/conversation-service.js';
import * as inviteService from '../service/invite-service.js';
import {
  botTestConfig,
  TEST_AUTH_HEADERS,
  TEST_OWNER_ID,
  TEST_SERVICE_TOKEN,
} from '../test/bot-fixtures.js';

const CLIENT_ID = '99999992';
const UPDATE_ID = 1;
const CLIENT_TEXT = 'Условная заявка для теста';
const STORAGE_ERROR = 'Условная подробность ошибки записи';
const INVITE_CODE = 'synthetic-invite-code';

describe('маршруты бота', () => {
  let app: ReturnType<typeof createApp>;
  let db: ReturnType<typeof createDb>;
  let logs: string;
  const startNewLead = vi.fn();
  const chat = vi.fn<LlmClient['chat']>();
  const handleMessage =
    vi.fn<
      ReturnType<
        typeof conversationService.createConversationService
      >['handleMessage']
    >();

  beforeEach(() => {
    logs = '';
    startNewLead.mockReset();
    chat.mockReset();
    handleMessage.mockReset();
    vi.spyOn(conversationService, 'createConversationService').mockReturnValue({
      handleMessage,
      startNewLead,
    });
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        logs += String(chunk);
        callback();
      },
    });
    app = createApp({
      bot: {
        db,
        llm: { chat },
        config: botTestConfig,
        serviceToken: TEST_SERVICE_TOKEN,
        ownerTelegramId: TEST_OWNER_ID,
      },
      logger: { stream },
    });
  });

  afterEach(async () => {
    await app.close();
    await db.$disconnect();
    vi.restoreAllMocks();
  });

  it.each([
    {},
    { telegramId: '0' },
    { telegramId: CLIENT_ID, clientId: 'other' },
  ])('отклоняет некорректный запрос новой заявки %j', async (payload) => {
    const response = await app.inject({
      method: 'POST',
      url: '/bot/leads/new',
      headers: TEST_AUTH_HEADERS,
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(startNewLead).not.toHaveBeenCalled();
  });

  it.each([
    {
      url: '/bot/leads/new',
      payload: { telegramId: CLIENT_ID },
    },
    {
      url: '/bot/start',
      payload: { telegramId: CLIENT_ID },
    },
    {
      url: '/bot/start',
      payload: { telegramId: CLIENT_ID, code: 'test-code' },
    },
    {
      url: '/bot/messages',
      payload: {
        telegramId: CLIENT_ID,
        updateId: UPDATE_ID,
        text: CLIENT_TEXT,
      },
    },
    {
      url: '/bot/invites',
      payload: { ownerTelegramId: TEST_OWNER_ID, maxUses: 1, days: 1 },
    },
  ])('возвращает 401 без токена на $url', async ({ url, payload }) => {
    const response = await app.inject({ method: 'POST', url, payload });

    expect(response.statusCode).toBe(401);
    expect(handleMessage).not.toHaveBeenCalled();
    expect(chat).not.toHaveBeenCalled();
  });

  it.each(['', 'other-token'])('отклоняет неверный токен %j', async (token) => {
    const response = await app.inject({
      method: 'POST',
      url: '/bot/messages',
      headers: { 'x-service-token': token },
      payload: {
        telegramId: CLIENT_ID,
        updateId: UPDATE_ID,
        text: CLIENT_TEXT,
      },
    });

    expect(response.statusCode).toBe(401);
    expect(handleMessage).not.toHaveBeenCalled();
  });

  it.each([
    { telegramId: '0' },
    { telegramId: CLIENT_ID, code: '' },
    { telegramId: CLIENT_ID, code: null },
    { telegramId: CLIENT_ID, ownerTelegramId: TEST_OWNER_ID },
  ])('отклоняет неверные данные старта %j', async (payload) => {
    const start = vi.spyOn(inviteService, 'redeemInvite');
    const response = await app.inject({
      method: 'POST',
      url: '/bot/start',
      headers: TEST_AUTH_HEADERS,
      payload,
    });
    expect(response.statusCode).toBe(400);
    expect(start).not.toHaveBeenCalled();
  });

  it('запрещает клиенту создавать приглашение', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/bot/invites',
      headers: TEST_AUTH_HEADERS,
      payload: { ownerTelegramId: CLIENT_ID, maxUses: 1, days: 1 },
    });

    expect(response.statusCode).toBe(403);
  });

  it.each([
    { caseName: 'пустой текст', text: '' },
    { caseName: 'пробелы', text: '   ' },
    { caseName: '5000 символов', text: 'я'.repeat(5000) },
    { caseName: 'нет текста', text: undefined },
  ])('отклоняет запрос: $caseName', async ({ text }) => {
    const response = await app.inject({
      method: 'POST',
      url: '/bot/messages',
      headers: TEST_AUTH_HEADERS,
      payload: { telegramId: CLIENT_ID, updateId: UPDATE_ID, text },
    });

    expect(response.statusCode).toBe(400);
    expect(handleMessage).not.toHaveBeenCalled();
  });

  it.each([undefined, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1])(
    'отклоняет некорректный updateId %j',
    async (updateId) => {
      const response = await app.inject({
        method: 'POST',
        url: '/bot/messages',
        headers: TEST_AUTH_HEADERS,
        payload: { telegramId: CLIENT_ID, text: CLIENT_TEXT, updateId },
      });

      expect(response.statusCode).toBe(400);
      expect(handleMessage).not.toHaveBeenCalled();
    },
  );

  it('исключает токен, текст сообщения и ошибку записи из логов', async () => {
    handleMessage
      .mockResolvedValueOnce({
        reply: 'Тестовый ответ.',
        leadId: null,
        ownerCard: null,
      })
      .mockRejectedValueOnce(new Error(`${STORAGE_ERROR}: ${CLIENT_TEXT}`));
    const send = () =>
      app.inject({
        method: 'POST',
        url: '/bot/messages',
        headers: TEST_AUTH_HEADERS,
        payload: {
          telegramId: CLIENT_ID,
          updateId: UPDATE_ID,
          text: CLIENT_TEXT,
        },
      });

    expect((await send()).statusCode).toBe(200);
    const failure = await send();

    expect(failure.statusCode).toBe(500);
    expect(failure.json()).toEqual({
      reply: expect.any(String),
      leadId: null,
      ownerCard: null,
    });
    expect(failure.body).not.toContain(STORAGE_ERROR);
    expect(failure.body).not.toContain(CLIENT_TEXT);
    expect(logs).not.toBe('');
    expect(logs).not.toContain(STORAGE_ERROR);
    expect(logs).not.toContain(CLIENT_TEXT);
    expect(logs).not.toContain(TEST_SERVICE_TOKEN);
    expect(handleMessage).toHaveBeenCalledTimes(2);
  });

  it('исключает код приглашения из логов при активации и ошибке', async () => {
    const redeem = vi
      .spyOn(inviteService, 'redeemInvite')
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error(INVITE_CODE));
    const start = () =>
      app.inject({
        method: 'POST',
        url: '/bot/start',
        headers: TEST_AUTH_HEADERS,
        payload: { telegramId: CLIENT_ID, code: INVITE_CODE },
      });

    expect((await start()).json()).toEqual({ ok: true });
    const failure = await start();
    expect(failure.statusCode).toBe(500);
    expect(failure.body).not.toContain(INVITE_CODE);
    expect(logs).not.toBe('');
    expect(logs).not.toContain(INVITE_CODE);
    expect(logs).not.toContain(TEST_SERVICE_TOKEN);
    expect(redeem).toHaveBeenCalledTimes(2);
  });
});
