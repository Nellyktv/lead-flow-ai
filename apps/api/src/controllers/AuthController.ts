import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PanelRole } from 'shared';
import {
  clearSession,
  getSessionRole,
  readSession,
  setSession,
} from '../middleware/session.js';
import type { createAuthService } from '../service/auth-service.js';
import { getClientIp } from '../utils/client-ip.js';

const openSession = (role: PanelRole, reply: FastifyReply) =>
  setSession(reply, role).send({ role });

export const createAuthController = (
  auth: ReturnType<typeof createAuthService>,
  cloudflare: boolean,
) => ({
  login: (password: string, reply: FastifyReply, request: FastifyRequest) => {
    const result = auth.login(getClientIp(request, cloudflare), password);
    if (result.outcome === 'rate_limited') {
      return reply
        .header('Retry-After', result.retryAfterSeconds)
        .code(429)
        .send({ error: result.outcome });
    }
    if (result.outcome === 'invalid_password')
      return reply.code(401).send({ error: result.outcome });

    return openSession('owner', reply);
  },
  demo: (request: FastifyRequest, reply: FastifyReply) => {
    // Между проверкой сессии и POST пользователь мог войти в другой вкладке.
    const role = readSession(request);
    return role ? reply.send({ role }) : openSession('demo', reply);
  },
  session: (request: FastifyRequest) => ({ role: getSessionRole(request) }),
  logout: (_request: FastifyRequest, reply: FastifyReply) =>
    clearSession(reply).code(204).send(),
});
