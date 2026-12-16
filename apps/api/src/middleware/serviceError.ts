import type { FastifyInstance } from 'fastify';

export const setServiceErrorHandler = (
  app: FastifyInstance,
  message: string,
) => {
  app.setErrorHandler((error, _request, reply) => {
    const { statusCode } = error as { statusCode?: number };
    if (statusCode && statusCode >= 400 && statusCode < 500)
      return reply.code(statusCode).send({ error: 'invalid_request' });

    app.log.error(message);
    return reply.code(500).send({ error: 'unavailable' });
  });
};
