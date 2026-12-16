import { z } from 'zod';

const LEAD_DECISIONS = ['taken', 'rejected'] as const;
export const LEAD_STATUSES = ['new', ...LEAD_DECISIONS] as const;
export const LEAD_FIELDS = [
  'service',
  'areaM2',
  'deadline',
  'budget',
  'district',
  'name',
  'phone',
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];
export type LeadDecision = (typeof LEAD_DECISIONS)[number];

export const leadIdSchema = z.string().regex(/^c[0-9a-z]{24}$/u);
export const leadDecisionSchema = z.enum(LEAD_DECISIONS);

export const leadFieldSchema = z.enum(LEAD_FIELDS);
export type LeadField = z.infer<typeof leadFieldSchema>;

const nonEmptyText = z.string().trim().min(1);

export const leadFieldsSchema = z
  .strictObject({
    service: nonEmptyText,
    areaM2: z.number().positive(),
    deadline: nonEmptyText,
    budget: z.union([z.number().nonnegative(), nonEmptyText]),
    district: nonEmptyText,
    name: nonEmptyText,
    phone: nonEmptyText,
  })
  .partial();

export type LeadFields = z.infer<typeof leadFieldsSchema>;
