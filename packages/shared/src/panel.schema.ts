import { z } from 'zod';
import { botLeadStatusResultSchema } from './bot.schema.js';
import {
  LEAD_STATUSES,
  leadDecisionSchema,
  leadFieldSchema,
  leadFieldsSchema,
  leadIdSchema,
} from './lead.schema.js';
import { DAYS_PER_WEEK } from './working-hours.js';

export { NEW_LEAD_START_PAYLOAD } from './bot.schema.js';
export { LEAD_FIELDS, LEAD_STATUSES } from './lead.schema.js';
export type { LeadDecision, LeadStatus } from './lead.schema.js';

export const panelRoleSchema = z.enum(['owner', 'demo']);
export const panelSessionSchema = z.object({ role: panelRoleSchema });
export const panelLoginSchema = z.strictObject({ password: z.string() });
export const panelStatusSchema = z.strictObject({ status: leadDecisionSchema });
export const panelStatusResultSchema = botLeadStatusResultSchema;

export const panelLeadSchema = z.object({
  id: leadIdSchema,
  fields: leadFieldsSchema,
  missing: z.array(leadFieldSchema),
  status: z.enum(LEAD_STATUSES),
  isDemo: z.boolean(),
  createdAt: z.iso.datetime(),
});

export const panelListItemSchema = panelLeadSchema.extend({
  firstMessage: z.string().nullable(),
});

export const panelMessageSchema = z.object({
  id: z.int(),
  from: z.enum(['client', 'studio']),
  text: z.string(),
  createdAt: z.iso.datetime(),
});

export const panelListSchema = z.object({
  items: z.array(panelListItemSchema),
});
export const panelTrialsSchema = panelListSchema.extend({
  url: z
    .string()
    .regex(
      /^https:\/\/t\.me\/[a-zA-Z0-9_]{5,32}\?start=(?:trial_[\w-]{32}|new)$/u,
    )
    .nullable(),
  connected: z.boolean(),
});
export const panelDetailSchema = z.object({
  lead: panelLeadSchema,
  messages: z.array(panelMessageSchema),
});

const countSchema = z.int().nonnegative();
export const panelWeekStatsSchema = z.object({
  days: z
    .array(z.object({ date: z.iso.date(), count: countSchema }))
    .length(DAYS_PER_WEEK),
  total: countSchema,
  taken: countSchema,
  rejected: countSchema,
  complete: countSchema,
});

export type PanelLead = z.infer<typeof panelLeadSchema>;
export type PanelListItem = z.infer<typeof panelListItemSchema>;
export type PanelRole = z.infer<typeof panelRoleSchema>;
export type PanelMessage = z.infer<typeof panelMessageSchema>;
export type PanelWeekStats = z.infer<typeof panelWeekStatsSchema>;
