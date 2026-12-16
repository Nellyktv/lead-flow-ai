import { Prisma } from '@prisma/client';
import { z } from 'zod';

const constraintMetaSchema = z.object({
  modelName: z.string().optional(),
  table: z.string().optional(),
  target: z.union([z.string(), z.array(z.string())]).optional(),
  driverAdapterError: z
    .object({
      cause: z.object({
        constraint: z.object({
          index: z.string().optional(),
          fields: z.array(z.string()).optional(),
        }),
      }),
    })
    .optional(),
});

export const isUniqueConstraint = (
  error: unknown,
  model: string,
  field: string,
) => {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  )
    return false;

  const { data: meta } = constraintMetaSchema.safeParse(error.meta);
  if (!meta) return false;

  const index = `${model}_${field}_key`;
  const constraint = meta.driverAdapterError?.cause.constraint;
  if (meta.target === index || constraint?.index === index) return true;

  const fields = Array.isArray(meta.target) ? meta.target : constraint?.fields;
  return (
    (meta.modelName ?? meta.table) === model &&
    fields?.length === 1 &&
    fields[0] === field
  );
};
