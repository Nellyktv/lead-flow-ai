import { z } from 'zod';
import { leadFieldSchema, leadFieldsSchema } from './lead.schema.js';

const messageSchema = z.string().trim().min(1);

export const agentActionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('ask_clarification'),
    question: messageSchema,
  }),
  z.strictObject({
    type: z.literal('save_lead'),
    fields: leadFieldsSchema,
    missing: z.array(leadFieldSchema),
    reply: messageSchema,
  }),
  z.strictObject({
    type: z.literal('answer_faq'),
    reply: messageSchema,
  }),
  z.strictObject({
    type: z.literal('mark_spam'),
    reply: messageSchema,
  }),
]);

export type AgentAction = z.infer<typeof agentActionSchema>;
