import {
  botMessageSchema,
  botNewLeadSchema,
  botReplies,
  botStartSchema,
  MAX_MESSAGE_LENGTH,
} from 'shared';
import type { BotApi } from '../api/bot.api.js';
import ru from '../i18n/ru.json' with { type: 'json' };

const INVITE_MAX_USES = 1;
const INVITE_DAYS = 7;

export const createBotService = (api: BotApi) => ({
  start: async (telegramId: number, payload: string, updateId?: number) => {
    const code = payload.trim() || undefined;
    const input = botStartSchema.safeParse({
      telegramId,
      code,
      ...(code?.startsWith('trial_') ? { updateId } : {}),
    });
    if (!input.success) return ru.invalidInvite;

    const result = await api.redeemInvite(input.data);
    if (!result) return botReplies.unavailable;
    if (!result.ok)
      return code?.startsWith('trial_') ? ru.trialInvalid : ru.invalidInvite;
    return result.trial ? ru.trialWelcome : ru.welcome;
  },
  message: async (telegramId: number, updateId: number, text: string) => {
    if (text.length > MAX_MESSAGE_LENGTH)
      return { reply: ru.tooLong, leadId: null, ownerCard: null };
    const input = botMessageSchema.safeParse({ telegramId, updateId, text });
    if (!input.success)
      return { reply: ru.textOnly, leadId: null, ownerCard: null };

    const result = await api.sendMessage(input.data);
    return (
      result ?? { reply: botReplies.unavailable, leadId: null, ownerCard: null }
    );
  },
  newLead: async (telegramId: number, updateId: number) => {
    const input = botNewLeadSchema.safeParse({ telegramId, updateId });
    if (!input.success) return botReplies.unavailable;

    const result = await api.newLead(input.data);
    return result?.reply ?? botReplies.unavailable;
  },
  invite: async (ownerTelegramId: string, botUsername: string) => {
    const result = await api.createInvite({
      ownerTelegramId,
      maxUses: INVITE_MAX_USES,
      days: INVITE_DAYS,
    });
    if (!result) return botReplies.unavailable;

    const link = new URL(`https://t.me/${botUsername}`);
    link.searchParams.set('start', result.code);
    return link.href;
  },
});

export type BotService = ReturnType<typeof createBotService>;
