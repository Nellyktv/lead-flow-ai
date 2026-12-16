import { inspect } from 'node:util';
import * as shared from 'shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  expectReply,
  expectRequest,
  setupBotTest,
} from '../test/bot-fixtures.js';
import {
  API_URL,
  BOT_INFO,
  CLIENT_ID,
  GROUP_CHAT,
  INVITE_CODE,
  OWNER_ID,
  SERVICE_TOKEN,
  TOKEN,
  UPDATE_ID,
  makeCommand,
  makeUpdate,
  unsupportedUpdates,
} from '../test/telegram-fixtures.js';

const TEXT = 'Please renovate the demo kitchen 🧰';
const REPLY = 'Тестовый ответ <b>как текст</b>.';
const PRIVATE_VALUES = [TOKEN, SERVICE_TOKEN, INVITE_CODE, TEXT, REPLY];

const captureLogs = () => {
  const loggers = (['error', 'warn', 'log', 'info', 'debug'] as const).map(
    (level) => vi.spyOn(console, level).mockImplementation(() => undefined),
  );
  return () => loggers.flatMap((logger) => logger.mock.calls);
};

const expectPrivateLogs = (logCalls: unknown[]) => {
  const logs = inspect(logCalls, { depth: null });
  for (const value of PRIVATE_VALUES) expect(logs).not.toContain(value);
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Telegram client flow', () => {
  it('redeems a deep link and delegates repeated /start to the API', async () => {
    const { bot, fetch, send } = setupBotTest();
    fetch.mockImplementation(async () => Response.json({ ok: true }));

    await bot.handleUpdate(makeCommand(`/start ${INVITE_CODE}`));
    await bot.handleUpdate(makeCommand(`/start ${INVITE_CODE}`));

    expect(fetch).toHaveBeenCalledTimes(2);
    for (const index of [0, 1]) {
      await expectRequest(fetch, index, '/bot/start', {
        telegramId: String(CLIENT_ID),
        code: INVITE_CODE,
      });
    }
    expect(send).toHaveBeenCalledTimes(2);
    expectReply(send, /демо-бот.*санузел 5 м²/isu);
  });

  it('registers a client in private chat on /start without a code', async () => {
    const { bot, fetch, send } = setupBotTest();
    fetch.mockResolvedValueOnce(Response.json({ ok: true }));

    await bot.handleUpdate(makeCommand('/start'));

    expect(fetch).toHaveBeenCalledTimes(1);
    await expectRequest(fetch, 0, '/bot/start', {
      telegramId: String(CLIENT_ID),
    });
    expect(send).toHaveBeenCalledTimes(1);
    expectReply(send, /демо-бот.*санузел 5 м²/isu);
  });

  it('shows the fallback on /start when the API is unavailable', async () => {
    const { bot, fetch, send } = setupBotTest();
    const getLogCalls = captureLogs();
    fetch.mockRejectedValueOnce(new Error(PRIVATE_VALUES.join(' ')));

    await bot.handleUpdate(makeCommand('/start'));

    expect(fetch).toHaveBeenCalledTimes(1);
    await expectRequest(fetch, 0, '/bot/start', {
      telegramId: String(CLIENT_ID),
    });
    expect(send).toHaveBeenCalledTimes(1);
    expectReply(send, shared.botReplies.unavailable);
    expectPrivateLogs(getLogCalls());
  });

  it.each(['invalid', 'expired', 'exhausted'])(
    'explains how to start without a link when the invite is %s',
    async (reason) => {
      const { bot, fetch, send } = setupBotTest();
      fetch.mockResolvedValueOnce(Response.json({ ok: false, reason }));

      await bot.handleUpdate(makeCommand(`/start ${INVITE_CODE}`));

      expect(fetch).toHaveBeenCalledTimes(1);
      expectReply(send, /приглашен|код/iu);
      expectReply(send, /\/start\b/u);
    },
  );

  it('sends a valid text and Telegram update ID and replies without a parse mode', async () => {
    const { bot, fetch, send } = setupBotTest();
    fetch.mockResolvedValueOnce(
      Response.json({ reply: REPLY, leadId: 'demo-lead' }),
    );

    await bot.handleUpdate(makeUpdate({ text: TEXT }));

    await expectRequest(fetch, 0, '/bot/messages', {
      telegramId: String(CLIENT_ID),
      updateId: UPDATE_ID,
      text: TEXT,
    });
    expectReply(send, REPLY);
    expect(send.mock.lastCall?.[0]).not.toHaveProperty('parse_mode');
  });

  it('allows the full LLM budget plus time for API storage and transport', async () => {
    const { bot, fetch } = setupBotTest();
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    fetch.mockResolvedValueOnce(Response.json({ reply: REPLY, leadId: null }));

    await bot.handleUpdate(makeUpdate({ text: TEXT }));

    const [requestTimeout] = timeout.mock.lastCall ?? [];
    expect(requestTimeout).toBeGreaterThan(shared.LLM_TOTAL_BUDGET_MS);
    expect(requestTimeout).toBe(shared.BOT_API_TIMEOUT_MS);
  });

  it.each([
    ['access denied', 200],
    ['daily limit', 200],
    ['storage error', 500],
  ] as const)('passes through the API reply for %s', async (reason, status) => {
    const { bot, fetch, send } = setupBotTest();
    const reply =
      reason === 'storage error'
        ? shared.botReplies.unavailable
        : `${REPLY} (${reason})`;
    const response = Response.json({ reply, leadId: null }, { status });
    const parseReply = vi.spyOn(response, 'json');
    fetch.mockResolvedValueOnce(response);

    await bot.handleUpdate(makeUpdate({ text: TEXT }));

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(parseReply).toHaveBeenCalledTimes(1);
    expectReply(send, reply);
  });

  it('processes five incoming messages in order and preserves the ID on replay', async () => {
    const { bot, fetch, send } = setupBotTest();
    const offsets = [0, 1, 2, 3, 4, 1];
    offsets.forEach((offset) => {
      fetch.mockResolvedValueOnce(
        Response.json({ reply: String(offset), leadId: null }),
      );
    });

    // grammY dispatches the updates in a polling batch sequentially.
    for (const offset of offsets) {
      await bot.handleUpdate(
        makeUpdate({ text: `Демо ${offset}` }, CLIENT_ID, UPDATE_ID + offset),
      );
    }

    expect(fetch).toHaveBeenCalledTimes(offsets.length);
    for (const [index, offset] of offsets.entries()) {
      await expectRequest(fetch, index, '/bot/messages', {
        telegramId: String(CLIENT_ID),
        updateId: UPDATE_ID + offset,
        text: `Демо ${offset}`,
      });
      expect(send).toHaveBeenNthCalledWith(
        index + 1,
        expect.objectContaining({ text: String(offset) }),
      );
    }
  });

  it.each(Object.entries(unsupportedUpdates))(
    'rejects %s without calling the API',
    async (kind, update) => {
      const { bot, fetch, send } = setupBotTest();

      await bot.handleUpdate(update);

      expect(fetch).not.toHaveBeenCalled();
      expectReply(send, kind === 'oversized' ? /слишком длинн/iu : /текст/iu);
    },
  );

  it.each([
    ['text', makeUpdate({ text: TEXT, chat: GROUP_CHAT })],
    ['/start', makeCommand('/start', CLIENT_ID, GROUP_CHAT)],
    [
      '/start with invite',
      makeCommand(`/start ${INVITE_CODE}`, CLIENT_ID, GROUP_CHAT),
    ],
  ] as const)('ignores %s in a group', async (_kind, update) => {
    const { bot, fetch, send } = setupBotTest();

    await bot.handleUpdate(update);

    expect(fetch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('Telegram owner commands', () => {
  it('sends a private invitation link to the configured owner', async () => {
    const { bot, fetch, send } = setupBotTest();
    fetch.mockResolvedValueOnce(Response.json({ code: INVITE_CODE }));

    await bot.handleUpdate(makeCommand('/invite', OWNER_ID));

    const request = new Request(...fetch.mock.calls[0]);
    expect(request.url).toBe(`${API_URL}/bot/invites`);
    expect(request.method).toBe('POST');
    expect(request.headers.get('x-service-token')).toBe(SERVICE_TOKEN);
    expect(await request.json()).toEqual({
      ownerTelegramId: String(OWNER_ID),
      maxUses: expect.any(Number),
      days: expect.any(Number),
    });
    expectReply(
      send,
      new RegExp(`https://t\\.me/${BOT_INFO.username}\\?start=${INVITE_CODE}`),
      OWNER_ID,
    );
  });

  it.each([
    ['another user', makeCommand('/invite')],
    ['the owner in a group', makeCommand('/invite', OWNER_ID, GROUP_CHAT)],
  ] as const)('ignores /invite from %s', async (_source, update) => {
    const { bot, fetch, send } = setupBotTest();

    await bot.handleUpdate(update);

    expect(fetch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('Telegram client recovery', () => {
  it.each([
    [
      'network failure',
      () => Promise.reject(new Error(PRIVATE_VALUES.join(' '))),
    ],
    ['server error', async () => new Response(null, { status: 500 })],
    [
      'server diagnostics',
      async () =>
        Response.json(
          { reply: PRIVATE_VALUES.join(' '), leadId: null },
          { status: 500 },
        ),
    ],
    ['invalid response', async () => Response.json({ reply: 42 })],
  ] as const)('continues after API %s', async (_kind, fail) => {
    const { bot, fetch, send } = setupBotTest();
    const getLogCalls = captureLogs();
    fetch.mockImplementationOnce(fail);
    fetch.mockResolvedValueOnce(Response.json({ reply: REPLY, leadId: null }));

    await bot.handleUpdate(makeUpdate({ text: TEXT }));

    expectReply(send, /(?:попробуйте|повторите).*минут/iu);

    await bot.handleUpdate(
      makeUpdate({ text: TEXT }, CLIENT_ID, UPDATE_ID + 1),
    );

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);
    expectReply(send, REPLY);
    expectPrivateLogs(getLogCalls());
  });

  it('logs a blocked send without leaking Telegram or service credentials, a code or text', async () => {
    const { bot, fetch, send, rejectNextSend } = setupBotTest();
    const getLogCalls = captureLogs();
    rejectNextSend(
      `Forbidden: bot was blocked by the user (${TOKEN} ${SERVICE_TOKEN} ${INVITE_CODE} ${TEXT})`,
    );
    fetch.mockImplementation(async () =>
      Response.json({ reply: REPLY, leadId: null }),
    );

    await bot.handleUpdate(makeUpdate({ text: TEXT }));
    await bot.handleUpdate(
      makeUpdate({ text: TEXT }, CLIENT_ID, UPDATE_ID + 1),
    );

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);
    expectReply(send, REPLY);
    const logCalls = getLogCalls();
    expect(logCalls.length).toBeGreaterThan(0);
    expectPrivateLogs(logCalls);
  });
});
