import type { CommandContext, Context } from 'grammy';
import type { BotService } from '../services/bot.service.js';

export const handleInvite =
  (invite: BotService['invite'], ownerTelegramId: string) =>
  async (ctx: CommandContext<Context>) => {
    if (!ctx.from || String(ctx.from.id) !== ownerTelegramId) return;
    const { username } = ctx.me;
    if (!username) return;
    const reply = await invite(ownerTelegramId, username);
    await ctx.reply(reply, { link_preview_options: { is_disabled: true } });
  };
