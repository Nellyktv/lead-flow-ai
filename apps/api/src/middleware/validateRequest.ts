import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ZodType } from 'zod';

export const validateRequest =
  <T>(
    schema: ZodType<T>,
    handler: (data: T, reply: FastifyReply, request: FastifyRequest) => unknown,
  ) =>
  async (request: FastifyRequest, reply: FastifyReply) => {
    const input = schema.safeParse(request);
    if (!input.success)
      return reply.code(400).send({ error: 'invalid_request' });
    return handler(input.data, reply, request);
  };
