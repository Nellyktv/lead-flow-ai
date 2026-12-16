import { expect, vi } from 'vitest';
import { createBot } from '../bot.js';
import {
  API_URL,
  BOT_INFO,
  CLIENT_ID,
  OWNER_ID,
  SERVICE_TOKEN,
  TOKEN,
} from './telegram-fixtures.js';

export const setupBotTest = () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  const send = vi.fn<(payload: unknown) => void>();
  const edit = vi.fn<(payload: unknown) => void>();
  const answer = vi.fn<(payload: unknown) => void>();
  const sendRejections: { description: string; chatId?: number }[] = [];
  let editRejection: string | undefined;
  let answerRejection: string | undefined;
  const bot = createBot({
    token: TOKEN,
    apiBaseUrl: API_URL,
    serviceToken: SERVICE_TOKEN,
    ownerTelegramId: String(OWNER_ID),
    botInfo: BOT_INFO,
  });
  bot.api.config.use(async (_next, method, payload) => {
    switch (method) {
      case 'sendMessage': {
        send(payload);
        const chatId = (payload as { chat_id: unknown }).chat_id;
        const rejectionIndex = sendRejections.findIndex(
          (rejection) =>
            rejection.chatId === undefined || rejection.chatId === chatId,
        );
        if (rejectionIndex >= 0) {
          const [{ description }] = sendRejections.splice(rejectionIndex, 1);
          return { ok: false, error_code: 403, description };
        }
        break;
      }
      case 'editMessageText':
        edit(payload);
        if (editRejection) {
          const description = editRejection;
          editRejection = undefined;
          return { ok: false, error_code: 400, description };
        }
        break;
      case 'answerCallbackQuery':
        answer(payload);
        if (answerRejection) {
          const description = answerRejection;
          answerRejection = undefined;
          return { ok: false, error_code: 400, description };
        }
        break;
      default:
        throw new Error('Unexpected Telegram method');
    }
    return { ok: true, result: undefined as never };
  });

  return {
    bot,
    fetch,
    send,
    edit,
    answer,
    rejectNextSend: (description: string, chatId?: number) => {
      sendRejections.push({ description, chatId });
    },
    rejectNextEdit: (description: string) => {
      editRejection = description;
    },
    rejectNextAnswer: (description: string) => {
      answerRejection = description;
    },
  };
};

export const expectRequest = async (
  fetch: ReturnType<typeof setupBotTest>['fetch'],
  index: number,
  path: string,
  body: unknown,
  method = 'POST',
) => {
  const request = new Request(...fetch.mock.calls[index]);
  expect(request.url).toBe(`${API_URL}${path}`);
  expect(request.method).toBe(method);
  expect(request.headers.get('x-service-token')).toBe(SERVICE_TOKEN);
  expect(await request.json()).toEqual(body);
};

export const expectReply = (
  send: ReturnType<typeof setupBotTest>['send'],
  text: string | RegExp,
  chatId = CLIENT_ID,
) => {
  const payload = send.mock.lastCall?.[0];
  expect(payload).toMatchObject({ chat_id: chatId });
  expect(payload).toHaveProperty('text');
  if (typeof text === 'string') expect(payload).toHaveProperty('text', text);
  else expect(payload).toHaveProperty('text', expect.stringMatching(text));
};
