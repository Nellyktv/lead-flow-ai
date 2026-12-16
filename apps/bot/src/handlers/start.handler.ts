import type { CommandContext, Context } from 'grammy';
import type { BotService } from '../services/bot.service.js';

export const handleStart =
  (start: BotService['start']) => async (ctx: CommandContext<Context>) => {
    if (!ctx.from) return;
    const reply = await start(ctx.from.id, ctx.match, ctx.update.update_id);
    await ctx.reply(reply);
  };
