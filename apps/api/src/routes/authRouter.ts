import type { FastifyPluginAsync } from 'fastify';
import { panelLoginSchema } from 'shared';
import { z } from 'zod';
import { createAuthController } from '../controllers/AuthController.js';
import { requireSameOrigin } from '../middleware/sameOrigin.js';
import { requireSession } from '../middleware/session.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { createAuthService } from '../service/auth-service.js';

interface AuthOptions {
  ownerPassword: string;
  cloudflare: boolean;
}

const loginRequestSchema = z.object({ body: panelLoginSchema });

export const authRouter: FastifyPluginAsync<AuthOptions> = async (
  app,
  { ownerPassword, cloudflare },
) => {
  const controller = createAuthController(
    createAuthService(ownerPassword),
    cloudflare,
  );
  const mutation = { onRequest: requireSameOrigin };

  app.post(
    '/login',
    mutation,
    validateRequest(loginRequestSchema, ({ body }, reply, request) =>
      controller.login(body.password, reply, request),
    ),
  );
  app.post('/demo', mutation, controller.demo);
  app.get('/session', { onRequest: requireSession }, controller.session);
  app.post('/logout', mutation, controller.logout);
};
