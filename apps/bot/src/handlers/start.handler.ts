import type { CommandContext, Context } from 'grammy';
import { NEW_LEAD_START_PAYLOAD } from 'shared';
import type { BotService } from '../services/bot.service.js';

export const handleStart =
  (start: BotService['start'], newLead: BotService['newLead']) =>
  async (ctx: CommandContext<Context>) => {
    if (!ctx.from) return;
    const { id } = ctx.from;
    const { update_id: updateId } = ctx.update;
    const reply =
      ctx.match.trim() === NEW_LEAD_START_PAYLOAD
        ? await newLead(id, updateId)
        : await start(id, ctx.match, updateId);
    await ctx.reply(reply);
  };
