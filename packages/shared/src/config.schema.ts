import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { leadFieldSchema } from './lead.schema.js';
import { workingHoursSchema } from './working-hours.js';

const nonEmptyText = z.string().trim().min(1);

const rangeSchema = (bound: z.ZodNumber) =>
  z
    .strictObject({ min: bound, max: bound })
    .refine(({ min, max }) => min <= max, { path: ['max'] });

const serviceSchema = z.strictObject({
  key: nonEmptyText,
  title: nonEmptyText,
  pricePerM2: rangeSchema(z.number().positive()),
  days: rangeSchema(z.number().int().positive()),
});

export const businessConfigSchema = z.strictObject({
  name: nonEmptyText,
  services: z
    .array(serviceSchema)
    .min(1)
    .refine(
      (services) =>
        new Set(services.map(({ key }) => key)).size === services.length,
    ),
  faq: z.array(
    z.strictObject({ question: nonEmptyText, answer: nonEmptyText }),
  ),
  requiredFields: z
    .array(leadFieldSchema)
    .refine((fields) => new Set(fields).size === fields.length),
  workingHours: workingHoursSchema,
});

export type BusinessConfig = z.infer<typeof businessConfigSchema>;

export const loadBusinessConfig = (path: string): BusinessConfig =>
  businessConfigSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
