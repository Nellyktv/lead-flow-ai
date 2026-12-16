import { z } from 'zod';

const MIN_SESSION_SECRET_LENGTH = 32;

export const panelCredentialsSchema = z.object({
  ownerPassword: z.string().refine((value) => value.trim().length > 0),
  sessionSecret: z
    .string()
    .refine((value) => [...value.trim()].length >= MIN_SESSION_SECRET_LENGTH),
});

export type PanelCredentials = z.infer<typeof panelCredentialsSchema>;
