import {
  BOT_API_TIMEOUT_MS,
  botInviteResultSchema,
  botLeadStatusConflictSchema,
  botLeadStatusResultSchema,
  botMessageResultSchema,
  botNewLeadResultSchema,
  botReplies,
  botStartResultSchema,
  type BotInvite,
  type BotLeadStatus,
  type BotLeadStatusConflict,
  type BotLeadStatusResult,
  type BotMessage,
  type BotNewLead,
  type BotStart,
} from 'shared';
import { z, type ZodType } from 'zod';

const HTTP_INTERNAL_SERVER_ERROR = 500;
const HTTP_CONFLICT = 409;
const storageErrorSchema = z.object({
  reply: z.literal(botReplies.unavailable),
  leadId: z.null(),
  ownerCard: z.null().default(null),
});

export const createBotApi = (apiBaseUrl: string, serviceToken: string) => {
  const baseUrl = new URL(apiBaseUrl);

  const request = async <T>(
    method: 'POST' | 'PATCH',
    path: string,
    body: object,
    schema: ZodType<T>,
    errorSchemas?: Record<number, ZodType<T>>,
  ) => {
    try {
      const response = await fetch(new URL(path, baseUrl), {
        method,
        headers: {
          'content-type': 'application/json',
          'x-service-token': serviceToken,
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(BOT_API_TIMEOUT_MS),
      });
      const responseSchema = response.ok
        ? schema
        : errorSchemas?.[response.status];
      return responseSchema?.parse(await response.json()) ?? null;
    } catch {
      return null;
    }
  };

  return {
    redeemInvite: (body: BotStart) =>
      request('POST', '/bot/start', body, botStartResultSchema),
    sendMessage: (body: BotMessage) =>
      request('POST', '/bot/messages', body, botMessageResultSchema, {
        [HTTP_INTERNAL_SERVER_ERROR]: storageErrorSchema,
      }),
    newLead: (body: BotNewLead) =>
      request('POST', '/bot/leads/new', body, botNewLeadResultSchema),
    createInvite: (body: BotInvite) =>
      request('POST', '/bot/invites', body, botInviteResultSchema),
    changeLeadStatus: (leadId: string, body: BotLeadStatus) =>
      request<BotLeadStatusResult | BotLeadStatusConflict>(
        'PATCH',
        `/bot/leads/${leadId}/status`,
        body,
        botLeadStatusResultSchema,
        { [HTTP_CONFLICT]: botLeadStatusConflictSchema },
      ),
  };
};

export type BotApi = ReturnType<typeof createBotApi>;
