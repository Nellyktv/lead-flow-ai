import {
  botMessageSchema,
  botReplies,
  botStartSchema,
  MAX_MESSAGE_LENGTH,
} from 'shared';
import type { BotApi } from '../api/bot.api.js';
import ru from '../i18n/ru.json' with { type: 'json' };

const INVITE_MAX_USES = 1;
const INVITE_DAYS = 7;

export const createBotService = (api: BotApi) => ({
  start: async (telegramId: number, payload: string) => {
    const code = payload.trim() || undefined;
    const input = botStartSchema.safeParse({ telegramId, code });
    if (!input.success) return ru.invalidInvite;

    const result = await api.redeemInvite(input.data);
    if (!result) return botReplies.unavailable;
    return result.ok ? ru.welcome : ru.invalidInvite;
  },
  message: async (telegramId: number, updateId: number, text: string) => {
    if (text.length > MAX_MESSAGE_LENGTH)
      return { reply: ru.tooLong, ownerCard: null };
    const input = botMessageSchema.safeParse({ telegramId, updateId, text });
    if (!input.success) return { reply: ru.textOnly, ownerCard: null };

    const result = await api.sendMessage(input.data);
    return result ?? { reply: botReplies.unavailable, ownerCard: null };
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
