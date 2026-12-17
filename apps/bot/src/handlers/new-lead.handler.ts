import type { CommandContext, Context, Filter } from 'grammy';
import ru from '../i18n/ru.json' with { type: 'json' };
import type { BotService } from '../services/bot.service.js';

export const NEW_LEAD_CALLBACK_DATA = 'new_lead';
export const NEW_LEAD_KEYBOARD = {
  inline_keyboard: [
    [{ text: ru.newLeadButton, callback_data: NEW_LEAD_CALLBACK_DATA }],
  ],
};

export const handleNewLead =
  (newLead: BotService['newLead']) => async (ctx: CommandContext<Context>) => {
    if (ctx.from)
      await ctx.reply(await newLead(ctx.from.id, ctx.update.update_id));
  };

export const handleNewLeadCallback =
  (newLead: BotService['newLead']) =>
  async (ctx: Filter<Context, 'callback_query:data'>) => {
    const { message, from } = ctx.callbackQuery;
    try {
      await ctx.answerCallbackQuery();
    } catch {
      console.error('New lead callback answer failed');
    }

    if (message?.chat.type !== 'private' || message.chat.id !== from.id) return;
    await ctx.reply(await newLead(from.id, ctx.update.update_id));
  };
