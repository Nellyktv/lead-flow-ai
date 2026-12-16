import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  expectReply,
  expectRequest,
  setupBotTest,
} from '../test/bot-fixtures.js';
import {
  CARD_TEXT,
  CLIENT_REPLY,
  KEYBOARD,
  LEAD_ID,
  LEAD_PATH,
  TAKE,
  createMessageResponse,
  makeCallback,
} from '../test/owner-card-fixtures.js';
import {
  BOT_INFO,
  CLIENT_ID,
  GROUP_CHAT,
  OWNER_ID,
  makeUpdate,
} from '../test/telegram-fixtures.js';

const OTHER_LEAD_ID = 'clzn9q80d0001spc0frf36s7q';

const invalidButton = (callback_data: string) =>
  makeCallback(callback_data, OWNER_ID, undefined, {
    inline_keyboard: [[{ text: 'Беру', callback_data }]],
  });

const expectUpdatedCard = (
  edit: ReturnType<typeof setupBotTest>['edit'],
  status: string,
) => {
  expect(edit).toHaveBeenCalledOnce();
  const payload = edit.mock.lastCall?.[0];
  expect(payload).toMatchObject({ chat_id: OWNER_ID, message_id: 8 });
  expect(payload).toHaveProperty('text', expect.stringContaining(CARD_TEXT));
  expect(payload).toHaveProperty('text', expect.stringContaining(status));
  expect(payload).not.toHaveProperty('parse_mode');
  expect(payload).not.toHaveProperty('reply_markup.inline_keyboard.0');
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('карточка заявки в Telegram', () => {
  it('отправляет карточку с двумя кнопками только владелице', async () => {
    const { bot, fetch, send } = setupBotTest();
    fetch.mockResolvedValueOnce(
      createMessageResponse({ leadId: LEAD_ID, text: CARD_TEXT }),
    );

    await bot.handleUpdate(makeUpdate({ text: 'Демо-заявка' }));

    expect(send).toHaveBeenCalledTimes(2);
    const ownerPayload = send.mock.calls.find(
      ([payload]) => (payload as { chat_id: unknown }).chat_id === OWNER_ID,
    )?.[0];
    expect(ownerPayload).toMatchObject({
      chat_id: OWNER_ID,
      text: CARD_TEXT,
      reply_markup: KEYBOARD,
    });
    expect(ownerPayload).not.toHaveProperty('parse_mode');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        chat_id: CLIENT_ID,
        text: CLIENT_REPLY,
      }),
    );
  });

  it('для дополнения к заявке отвечает только клиенту', async () => {
    const { bot, fetch, send } = setupBotTest();
    fetch.mockResolvedValueOnce(createMessageResponse(null));

    await bot.handleUpdate(makeUpdate({ text: 'Демо-дополнение' }));

    expect(send).toHaveBeenCalledOnce();
    expectReply(send, CLIENT_REPLY);
  });

  it.each([
    ['take', 'taken', 'Взято'],
    ['reject', 'rejected', 'Отклонено'],
  ] as const)(
    'обрабатывает кнопку %s владелицы',
    async (action, status, label) => {
      const { bot, fetch, edit, answer } = setupBotTest();
      fetch.mockResolvedValueOnce(
        Response.json({ lead: { id: LEAD_ID, status } }),
      );

      await bot.handleUpdate(makeCallback(`lead:${LEAD_ID}:${action}`));

      await expectRequest(
        fetch,
        0,
        LEAD_PATH,
        { status, actorTelegramId: String(OWNER_ID) },
        'PATCH',
      );
      expectUpdatedCard(edit, label);
      expect(answer).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ['другой отправитель', makeCallback(TAKE, CLIENT_ID)],
    ['групповой чат', makeCallback(TAKE, OWNER_ID, GROUP_CHAT)],
    [
      'другой личный чат',
      makeCallback(TAKE, OWNER_ID, {
        type: 'private',
        id: CLIENT_ID,
        first_name: 'Demo',
      }),
    ],
    [
      'чужой автор карточки',
      makeCallback(TAKE, OWNER_ID, undefined, KEYBOARD, BOT_INFO.id + 1),
    ],
    ['неверный CUID', invalidButton('lead:invalid:take')],
    ['неверное действие', invalidButton(`lead:${LEAD_ID}:new`)],
    ['подменённый CUID', makeCallback(`lead:${OTHER_LEAD_ID}:take`)],
  ] as const)('отклоняет нажатие без PATCH (%s)', async (_kind, update) => {
    const { bot, fetch, edit, answer } = setupBotTest();

    await bot.handleUpdate(update);

    expect(fetch).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
    expect(answer).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringMatching(/недоступ/iu),
      }),
    );
  });

  it.each([
    ['taken', 'Взято'],
    ['rejected', 'Отклонено'],
  ] as const)(
    'при 409 показывает фактический статус %s',
    async (status, label) => {
      const { bot, fetch, edit, answer } = setupBotTest();
      fetch.mockResolvedValueOnce(Response.json({ status }, { status: 409 }));

      await bot.handleUpdate(makeCallback());

      expectUpdatedCard(edit, label);
      expect(answer).toHaveBeenCalledWith(
        expect.objectContaining({
          text: expect.stringMatching(/уже/iu),
        }),
      );
    },
  );
});
