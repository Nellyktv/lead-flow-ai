import { botReplies } from 'shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  expectReply,
  expectRequest,
  setupBotTest,
} from '../test/bot-fixtures.js';
import { LEAD_ID, makeCallback } from '../test/owner-card-fixtures.js';
import {
  CLIENT_ID,
  GROUP_CHAT,
  OWNER_ID,
  UPDATE_ID,
  makeCommand,
  makeUpdate,
} from '../test/telegram-fixtures.js';

const NEW_LEAD_PATH = '/bot/leads/new';
const NEW_LEAD_CALLBACK = 'new_lead';
const NEW_LEAD_KEYBOARD = {
  inline_keyboard: [
    [{ text: 'Новая заявка', callback_data: NEW_LEAD_CALLBACK }],
  ],
};
const PROMPT =
  'Опишите, что нужно отремонтировать. Например: «кухня 12 м², нужно к сентябрю».';
const TRIAL_CODE = 'trial_synthetic-test-code';
const CLIENT_CHAT = {
  type: 'private',
  id: CLIENT_ID,
  first_name: 'Demo',
} as const;
const CLIENT_TEXT = 'Хочу отремонтировать комнату';
const sendNewLead = (chat: Parameters<typeof makeCallback>[2] = CLIENT_CHAT) =>
  makeCallback(NEW_LEAD_CALLBACK, CLIENT_ID, chat, NEW_LEAD_KEYBOARD);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('новая заявка в Telegram', () => {
  it.each([
    ['сохранили', LEAD_ID, 'Передали вашу заявку.'],
    ['дополнили', LEAD_ID, 'Добавили к вашей заявке.'],
    ['уточнили', null, 'Какая площадь?'],
    ['рассчитали цену', null, 'Оценка готова.'],
    ['отклонили по лимиту', null, 'На сегодня сообщений достаточно.'],
    ['не получили ответ API', null, botReplies.unavailable],
  ] as const)(
    'показывает кнопку только при наличии заявки, когда %s',
    async (_kind, leadId, reply) => {
      const { bot, fetch, send } = setupBotTest();
      if (reply === botReplies.unavailable)
        fetch.mockRejectedValueOnce(new Error('offline'));
      else fetch.mockResolvedValueOnce(Response.json({ reply, leadId }));

      await bot.handleUpdate(makeUpdate({ text: CLIENT_TEXT }));

      expectReply(send, reply);
      const payload = send.mock.lastCall?.[0];
      if (leadId)
        expect(payload).toHaveProperty('reply_markup', NEW_LEAD_KEYBOARD);
      else expect(payload).not.toHaveProperty('reply_markup');
    },
  );

  it('кнопка клиента и /new обращаются к одному маршруту API', async () => {
    const { bot, fetch, send, answer, edit } = setupBotTest();
    fetch.mockImplementation(async () => Response.json({ reply: PROMPT }));

    await bot.handleUpdate(sendNewLead());
    await bot.handleUpdate({
      ...makeCommand('/new'),
      update_id: UPDATE_ID + 1,
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    for (const index of [0, 1]) {
      await expectRequest(fetch, index, NEW_LEAD_PATH, {
        telegramId: String(CLIENT_ID),
        updateId: UPDATE_ID + index,
      });
      expect(send).toHaveBeenNthCalledWith(
        index + 1,
        expect.objectContaining({ chat_id: CLIENT_ID, text: PROMPT }),
      );
    }
    expect(answer).toHaveBeenCalledTimes(1);
    expect(edit).not.toHaveBeenCalled();
  });

  it.each([
    ['персональном демо', TRIAL_CODE, PROMPT],
    ['обычном чате', undefined, PROMPT],
    ['чате незарегистрированного клиента', null, botReplies.startRequired],
  ] as const)(
    'обрабатывает /start new через маршрут новой заявки в %s',
    async (_kind, startCode, reply) => {
      const { bot, fetch, send } = setupBotTest();
      const registered = startCode !== null;
      if (registered) {
        fetch.mockResolvedValueOnce(
          Response.json(startCode ? { ok: true, trial: true } : { ok: true }),
        );
        await bot.handleUpdate(
          makeCommand(startCode ? `/start ${startCode}` : '/start'),
        );
        await expectRequest(fetch, 0, '/bot/start', {
          telegramId: String(CLIENT_ID),
          ...(startCode && { code: startCode, updateId: UPDATE_ID }),
        });
      }

      const updateId = UPDATE_ID + 1;
      fetch.mockResolvedValueOnce(Response.json({ reply }));
      await bot.handleUpdate({
        ...makeCommand('/start new'),
        update_id: updateId,
      });

      expect(fetch).toHaveBeenCalledTimes(registered ? 2 : 1);
      await expectRequest(fetch, registered ? 1 : 0, NEW_LEAD_PATH, {
        telegramId: String(CLIENT_ID),
        updateId,
      });
      expectReply(send, reply);
    },
  );

  it('передаёт в обычный маршрут приглашение, которое начинается с new', async () => {
    const { bot, fetch, send } = setupBotTest();
    const code = 'new-synthetic-invite';
    fetch.mockResolvedValueOnce(Response.json({ ok: true }));

    await bot.handleUpdate(makeCommand(`/start ${code}`));

    expect(fetch).toHaveBeenCalledTimes(1);
    await expectRequest(fetch, 0, '/bot/start', {
      telegramId: String(CLIENT_ID),
      code,
    });
    expectReply(send, /демо-бот/iu);
  });

  it.each([
    ['группе', GROUP_CHAT],
    ['чужом личном чате', { ...CLIENT_CHAT, id: OWNER_ID }],
  ] as const)(
    'подтверждает нажатие в %s без вызова API',
    async (_kind, chat) => {
      const { bot, fetch, send, answer } = setupBotTest();

      await bot.handleUpdate(sendNewLead(chat));

      expect(answer).toHaveBeenCalledTimes(1);
      expect(fetch).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each(['/new', '/start new'])('игнорирует %s в группе', async (command) => {
    const { bot, fetch, send } = setupBotTest();

    await bot.handleUpdate(makeCommand(command, CLIENT_ID, GROUP_CHAT));

    expect(fetch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('подтверждает нажатие и показывает подсказку при сбое API', async () => {
    const { bot, fetch, send, answer } = setupBotTest();
    fetch.mockRejectedValueOnce(new Error('offline'));

    await bot.handleUpdate(sendNewLead());

    expect(answer).toHaveBeenCalledTimes(1);
    await expectRequest(fetch, 0, NEW_LEAD_PATH, {
      telegramId: String(CLIENT_ID),
      updateId: UPDATE_ID,
    });
    expectReply(send, botReplies.unavailable);
  });
});
