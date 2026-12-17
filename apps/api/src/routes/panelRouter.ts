import cookie from '@fastify/cookie';
import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { setServiceErrorHandler } from '../middleware/serviceError.js';
import {
  createSessionSigner,
  SESSION_ROLE_DECORATOR,
  TRIAL_DECORATOR,
} from '../middleware/session.js';
import {
  panelCredentialsSchema,
  type PanelCredentials,
} from '../schemas/panel-credentials.schema.js';
import { startTrialCleanup } from '../service/trial-service.js';
import { authRouter } from './authRouter.js';
import { leadsRouter } from './leadsRouter.js';
import { trialsRouter, type TrialBot } from './trialsRouter.js';
import { statsRouter } from './statsRouter.js';

interface PanelOptions extends PanelCredentials {
  db: PrismaClient;
  trialBotUsername?: TrialBot;
  timezone: string;
  cloudflare?: boolean;
}

export const panelRouter: FastifyPluginAsync<PanelOptions> = async (
  app,
  {
    db,
    ownerPassword,
    sessionSecret,
    timezone,
    trialBotUsername,
    cloudflare = false,
  },
) => {
  if (
    !panelCredentialsSchema.safeParse({ ownerPassword, sessionSecret }).success
  )
    throw new Error('Invalid panel credentials configuration');

  await app.register(cookie, {
    secret: createSessionSigner(sessionSecret, ownerPassword),
  });
  app.decorateRequest(SESSION_ROLE_DECORATOR, null);
  app.decorateRequest(TRIAL_DECORATOR, null);
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });
  setServiceErrorHandler(app, 'Panel request failed');

  app.register(authRouter, { ownerPassword, cloudflare, prefix: '/auth' });
  if (trialBotUsername) {
    let stopCleanup: ReturnType<typeof startTrialCleanup> | undefined;
    app.addHook('onListen', async () => {
      stopCleanup = startTrialCleanup(db, () => {
        app.log.error('Trial cleanup failed');
      });
    });
    app.addHook('onClose', async () => stopCleanup?.());
  }
  app.register(trialsRouter, { db, trialBotUsername, cloudflare });
  app.register(leadsRouter, { db, prefix: '/leads' });
  app.register(statsRouter, { db, timezone, prefix: '/stats' });
};
