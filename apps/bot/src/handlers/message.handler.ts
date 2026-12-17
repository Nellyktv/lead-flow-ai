import type { Context, Filter } from 'grammy';
import type { BotService } from '../services/bot.service.js';
import type { OwnerCardService } from '../services/owner-card.service.js';
import { NEW_LEAD_KEYBOARD } from './new-lead.handler.js';

export const handleMessage =
  (message: BotService['message'], sendCard: OwnerCardService['send']) =>
  async (ctx: Filter<Context, 'message:text'>) => {
    if (!ctx.from) return;
    const { reply, leadId, ownerCard } = await message(
      ctx.from.id,
      ctx.update.update_id,
      ctx.message.text,
    );
    try {
      await ctx.reply(
        reply,
        leadId != null ? { reply_markup: NEW_LEAD_KEYBOARD } : undefined,
      );
    } finally {
      if (ownerCard) {
        try {
          await sendCard(ownerCard);
        } catch {
          console.error(
            `Owner card delivery failed leadId=${ownerCard.leadId}`,
          );
        }
      }
    }
  };
