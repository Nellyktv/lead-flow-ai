import type { onRequestAsyncHookHandler } from 'fastify';
import { compareSecret } from '../utils/compare-secret.js';

export const requireServiceToken = (
  token: string,
): onRequestAsyncHookHandler => {
  const matchesToken = token.trim() ? compareSecret(token) : undefined;
  return async (request, reply) => {
    const supplied = request.headers['x-service-token'];
    if (
      !matchesToken ||
      typeof supplied !== 'string' ||
      !supplied ||
      !matchesToken(supplied)
    ) {
      await reply.code(401).send({ error: 'unauthorized' });
    }
  };
};
