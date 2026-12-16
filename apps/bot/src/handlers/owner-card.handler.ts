import { GrammyError, type Context, type Filter } from 'grammy';
import { botReplies } from 'shared';
import ru from '../i18n/ru.json' with { type: 'json' };
import {
  parseOwnerAction,
  type OwnerCardService,
} from '../services/owner-card.service.js';

const TELEGRAM_BAD_REQUEST = 400;
const MESSAGE_NOT_MODIFIED =
  /^(?:Bad Request: )?message is not modified(?::|$)/iu;

export const handleOwnerCard =
  (changeStatus: OwnerCardService['changeStatus'], ownerTelegramId: string) =>
  async (ctx: Filter<Context, 'callback_query:data'>) => {
    const { data, from, message } = ctx.callbackQuery;
    const action = parseOwnerAction(data);
    if (
      String(from.id) !== ownerTelegramId ||
      message?.chat.type !== 'private' ||
      String(message.chat.id) !== ownerTelegramId ||
      message.from?.id !== ctx.me.id ||
      !message.text ||
      !action ||
      !message.reply_markup?.inline_keyboard.some((row) =>
        row.some(
          (button) =>
            'callback_data' in button && button.callback_data === data,
        ),
      )
    ) {
      await ctx.answerCallbackQuery({ text: ru.ownerCard.unavailable });
      return;
    }

    const result = await changeStatus(action.leadId, {
      status: action.status,
      actorTelegramId: String(from.id),
    });
    if (!result) {
      await ctx.answerCallbackQuery({ text: botReplies.unavailable });
      return;
    }

    try {
      await ctx.answerCallbackQuery({ text: result.notice });
    } catch {
      console.error('Owner card callback answer failed');
    }

    try {
      await ctx.editMessageText(
        `${message.text}\n\n${ru.ownerCard.status[result.status]}`,
        {
          reply_markup: { inline_keyboard: [] },
          link_preview_options: { is_disabled: true },
        },
      );
    } catch (error) {
      if (
        error instanceof GrammyError &&
        error.method === 'editMessageText' &&
        error.error_code === TELEGRAM_BAD_REQUEST &&
        MESSAGE_NOT_MODIFIED.test(error.description)
      )
        return;

      console.error('Owner card edit failed');
    }
  };
