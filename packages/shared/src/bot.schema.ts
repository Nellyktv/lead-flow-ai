import { z } from 'zod';
import { leadDecisionSchema, leadIdSchema } from './lead.schema.js';

export const NEW_LEAD_START_PAYLOAD = 'new';
export const DAILY_MESSAGE_LIMIT = 20;
export const MAX_MESSAGE_LENGTH = 4_096;
const MAX_OWNER_CARD_TEXT_LENGTH = MAX_MESSAGE_LENGTH - 32;
const MAX_INVITE_USES = 2_147_483_647;
const MAX_INVITE_CODE_LENGTH = 64;

export const telegramIdSchema = z.union([
  z.string().regex(/^[1-9]\d{0,15}$/u),
  z.int().positive().transform(String),
]);

const inviteCodeSchema = z
  .string()
  .max(MAX_INVITE_CODE_LENGTH)
  .regex(/^[\w-]+$/u);

export const botStartSchema = z.strictObject({
  telegramId: telegramIdSchema,
  code: inviteCodeSchema.optional(),
  updateId: z.int().nonnegative().optional(),
});

export const botNewLeadSchema = botStartSchema.pick({
  telegramId: true,
  updateId: true,
});

export const botMessageSchema = z.strictObject({
  telegramId: telegramIdSchema,
  updateId: z.int().nonnegative(),
  text: z.string().max(MAX_MESSAGE_LENGTH).trim().min(1),
});

export const botInviteSchema = z.strictObject({
  ownerTelegramId: telegramIdSchema,
  maxUses: z.int().positive().max(MAX_INVITE_USES),
  days: z.int().positive(),
});

export const botStartResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), trial: z.literal(true).optional() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['invalid', 'expired', 'exhausted']),
  }),
]);

export const botMessageResultSchema = z.object({
  reply: z.string().min(1),
  leadId: z.string().nullable(),
  ownerCard: z
    .object({
      leadId: leadIdSchema,
      text: z.string().min(1).max(MAX_OWNER_CARD_TEXT_LENGTH),
    })
    .nullable()
    .default(null),
});

export const botNewLeadResultSchema = botMessageResultSchema.pick({
  reply: true,
});

export const botInviteResultSchema = z.object({ code: inviteCodeSchema });

export const botLeadStatusSchema = z.strictObject({
  status: leadDecisionSchema,
  actorTelegramId: telegramIdSchema,
});

export const botLeadStatusResultSchema = z.object({
  lead: z.object({ id: leadIdSchema, status: leadDecisionSchema }),
});

export const botLeadStatusConflictSchema = z.object({
  status: leadDecisionSchema,
});

export type BotStart = z.infer<typeof botStartSchema>;
export type BotNewLead = z.infer<typeof botNewLeadSchema>;
export type BotNewLeadResult = z.infer<typeof botNewLeadResultSchema>;
export type BotMessage = z.infer<typeof botMessageSchema>;
export type BotInvite = z.infer<typeof botInviteSchema>;
export type BotStartResult = z.infer<typeof botStartResultSchema>;
export type BotMessageResult = z.infer<typeof botMessageResultSchema>;
export type BotOwnerCard = NonNullable<BotMessageResult['ownerCard']>;
export type BotLeadStatus = z.infer<typeof botLeadStatusSchema>;
export type BotLeadStatusResult = z.infer<typeof botLeadStatusResultSchema>;
export type BotLeadStatusConflict = z.infer<typeof botLeadStatusConflictSchema>;
