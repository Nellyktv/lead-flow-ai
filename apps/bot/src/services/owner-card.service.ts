import type { Api } from 'grammy';
import { leadIdSchema, type BotLeadStatus, type BotOwnerCard } from 'shared';
import type { BotApi } from '../api/bot.api.js';
import ru from '../i18n/ru.json' with { type: 'json' };

const CALLBACK_PREFIX = 'lead';
const ACTIONS = [
  { action: 'take', status: 'taken', label: ru.ownerCard.take },
  { action: 'reject', status: 'rejected', label: ru.ownerCard.reject },
] as const;

export const parseOwnerAction = (data: string) => {
  const [prefix, id, action, ...extra] = data.split(':');
  if (prefix !== CALLBACK_PREFIX || extra.length) return null;

  const leadId = leadIdSchema.safeParse(id);
  const decision = ACTIONS.find((button) => button.action === action);
  if (!leadId.success || !decision) return null;
  return { leadId: leadId.data, status: decision.status };
};

export const createOwnerCardService = (
  api: BotApi,
  telegram: Api,
  ownerTelegramId: string,
) => {
  const chatId = Number(ownerTelegramId);
  if (
    !Number.isSafeInteger(chatId) ||
    chatId <= 0 ||
    String(chatId) !== ownerTelegramId
  )
    throw new Error('Invalid owner Telegram ID');

  return {
    send: ({ leadId, text }: BotOwnerCard) =>
      telegram.sendMessage(chatId, text, {
        reply_markup: {
          inline_keyboard: [
            ACTIONS.map(({ action, label }) => ({
              text: label,
              callback_data: `${CALLBACK_PREFIX}:${leadId}:${action}`,
            })),
          ],
        },
        link_preview_options: { is_disabled: true },
      }),
    changeStatus: async (leadId: string, body: BotLeadStatus) => {
      const result = await api.changeLeadStatus(leadId, body);
      if (!result) return null;
      if ('status' in result)
        return {
          status: result.status,
          notice: ru.ownerCard.alreadyDecided[result.status],
        };
      if (result.lead.id !== leadId || result.lead.status !== body.status)
        return null;
      return {
        status: result.lead.status,
        notice: ru.ownerCard.status[result.lead.status],
      };
    },
  };
};

export type OwnerCardService = ReturnType<typeof createOwnerCardService>;
