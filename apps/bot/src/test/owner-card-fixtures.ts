import type { Update } from 'grammy/types';
import { BOT_INFO, OWNER_ID, UPDATE_ID } from './telegram-fixtures.js';

export const LEAD_ID = 'clzn9q80d0000spc0frf36s7q';
export const LEAD_PATH = `/bot/leads/${LEAD_ID}/status`;
export const TAKE = `lead:${LEAD_ID}:take`;
export const CARD_TEXT = 'Новая заявка\nРемонт санузла, 5 м²';
export const CLIENT_REPLY = 'Передали вашу заявку.';
export const KEYBOARD = {
  inline_keyboard: [
    [
      { text: 'Беру', callback_data: TAKE },
      { text: 'Отказ', callback_data: `lead:${LEAD_ID}:reject` },
    ],
  ],
};

export const makeCallback = (
  data = TAKE,
  actor = OWNER_ID,
  chat: NonNullable<Update['message']>['chat'] = {
    type: 'private',
    id: OWNER_ID,
    first_name: 'Demo',
  },
  replyMarkup = KEYBOARD,
  authorId = BOT_INFO.id,
) =>
  ({
    update_id: UPDATE_ID,
    callback_query: {
      id: 'demo-query',
      chat_instance: 'demo-chat',
      from: { id: actor, is_bot: false, first_name: 'Demo' },
      data,
      message: {
        message_id: 8,
        date: 1,
        from: { ...BOT_INFO, id: authorId },
        chat,
        text: CARD_TEXT,
        reply_markup: replyMarkup,
      },
    },
  }) satisfies Update;

export const createMessageResponse = (
  ownerCard: { leadId: string; text: string } | null,
) => Response.json({ reply: CLIENT_REPLY, leadId: LEAD_ID, ownerCard });
