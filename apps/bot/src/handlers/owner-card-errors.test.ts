import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectReply, setupBotTest } from '../test/bot-fixtures.js';
import {
  CARD_TEXT,
  CLIENT_REPLY,
  LEAD_ID,
  createMessageResponse,
  makeCallback,
} from '../test/owner-card-fixtures.js';
import {
  CLIENT_ID,
  OWNER_ID,
  SERVICE_TOKEN,
  TOKEN,
  UPDATE_ID,
  makeUpdate,
} from '../test/telegram-fixtures.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('сбои доставки и обновления карточки в Telegram', () => {
  it('дважды отвечает на «Беру» и не логирует неизменившуюся карточку', async () => {
    const { bot, fetch, edit, answer, rejectNextEdit } = setupBotTest();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const firstTap = makeCallback();
    const secondTap = {
      update_id: UPDATE_ID + 1,
      callback_query: { ...firstTap.callback_query, id: 'demo-query-next' },
    };
    fetch
      .mockResolvedValueOnce(
        Response.json({ lead: { id: LEAD_ID, status: 'taken' } }),
      )
      .mockResolvedValueOnce(
        Response.json({ status: 'taken' }, { status: 409 }),
      );

    await bot.handleUpdate(firstTap);
    rejectNextEdit(
      'Bad Request: message is not modified: specified content is unchanged',
    );
    await bot.handleUpdate(secondTap);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(edit).toHaveBeenCalledTimes(2);
    expect(edit.mock.calls[1]).toEqual(edit.mock.calls[0]);
    expect(answer).toHaveBeenCalledTimes(2);
    expect(answer).toHaveBeenLastCalledWith(
      expect.objectContaining({
        callback_query_id: secondTap.callback_query.id,
        text: expect.stringMatching(/уже/iu),
      }),
    );
    expect(log).not.toHaveBeenCalled();
  });

  it('при сбоях ответа и редактирования карточки пишет оба сообщения', async () => {
    const { bot, fetch, edit, answer, rejectNextAnswer, rejectNextEdit } =
      setupBotTest();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    rejectNextAnswer(`${TOKEN} ${CARD_TEXT}`);
    rejectNextEdit(`${SERVICE_TOKEN} ${CARD_TEXT}`);
    fetch.mockResolvedValueOnce(
      Response.json({ lead: { id: LEAD_ID, status: 'taken' } }),
    );

    await bot.handleUpdate(makeCallback());

    expect(answer).toHaveBeenCalledOnce();
    expect(edit).toHaveBeenCalledOnce();
    expect(log.mock.calls).toEqual([
      ['Owner card callback answer failed'],
      ['Owner card edit failed'],
    ]);
  });

  it('сообщает о сбое PATCH и оставляет кнопки для повтора', async () => {
    const { bot, fetch, edit, answer } = setupBotTest();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetch.mockRejectedValueOnce(new Error(`${SERVICE_TOKEN} ${CARD_TEXT}`));

    await bot.handleUpdate(makeCallback());

    expect(fetch).toHaveBeenCalledOnce();
    expect(edit).not.toHaveBeenCalled();
    expect(answer).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.any(String) }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(SERVICE_TOKEN);
    expect(JSON.stringify(log.mock.calls)).not.toContain(CARD_TEXT);
  });

  it('обрабатывает следующий апдейт после сбоя редактирования карточки', async () => {
    const { bot, fetch, send, edit, answer, rejectNextEdit } = setupBotTest();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    rejectNextEdit(`${TOKEN} ${SERVICE_TOKEN} ${CARD_TEXT}`);
    fetch
      .mockResolvedValueOnce(
        Response.json({ lead: { id: LEAD_ID, status: 'taken' } }),
      )
      .mockResolvedValueOnce(createMessageResponse(null));

    await bot.handleUpdate(makeCallback());
    await bot.handleUpdate(
      makeUpdate({ text: 'Демо-дополнение' }, CLIENT_ID, UPDATE_ID + 1),
    );

    expect(answer).toHaveBeenCalledOnce();
    expect(edit).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
    expectReply(send, CLIENT_REPLY);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN);
    expect(JSON.stringify(log.mock.calls)).not.toContain(SERVICE_TOKEN);
    expect(JSON.stringify(log.mock.calls)).not.toContain(CARD_TEXT);
  });

  it('пишет оба сообщения при сбоях доставки клиенту и владелице', async () => {
    const { bot, fetch, send, rejectNextSend } = setupBotTest();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    rejectNextSend(CLIENT_REPLY, CLIENT_ID);
    rejectNextSend(CARD_TEXT, OWNER_ID);
    fetch.mockResolvedValueOnce(
      createMessageResponse({ leadId: LEAD_ID, text: CARD_TEXT }),
    );

    await bot.handleUpdate(makeUpdate({ text: 'Демо-заявка' }));

    expect(send).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith('Telegram reply failed');
    expect(log).toHaveBeenCalledWith(
      `Owner card delivery failed leadId=${LEAD_ID}`,
    );
  });

  it.each([
    [
      'сбой доставки карточки',
      OWNER_ID,
      CLIENT_ID,
      CLIENT_REPLY,
      `Owner card delivery failed leadId=${LEAD_ID}`,
    ],
    [
      'клиент заблокировал бота',
      CLIENT_ID,
      OWNER_ID,
      CARD_TEXT,
      'Telegram reply failed',
    ],
  ] as const)(
    'пробует доставить оба сообщения (%s)',
    async (_caseName, blockedChat, reachableChat, text, logText) => {
      const { bot, fetch, send, rejectNextSend } = setupBotTest();
      const log = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      rejectNextSend(`${SERVICE_TOKEN} ${CARD_TEXT}`, blockedChat);
      fetch.mockResolvedValueOnce(
        createMessageResponse({ leadId: LEAD_ID, text: CARD_TEXT }),
      );

      await bot.handleUpdate(makeUpdate({ text: 'Демо-заявка' }));

      expect(send).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ chat_id: reachableChat, text }),
      );
      expect(log.mock.calls).toEqual([[logText]]);
      expect(JSON.stringify(log.mock.calls)).not.toContain(SERVICE_TOKEN);
      expect(JSON.stringify(log.mock.calls)).not.toContain(CARD_TEXT);
    },
  );
});
