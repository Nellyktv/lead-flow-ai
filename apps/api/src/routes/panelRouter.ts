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
import { purgeExpiredTrials } from '../service/trial-service.js';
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
    const cleanup = () =>
      purgeExpiredTrials(db).catch(() => {
        app.log.error('Trial cleanup failed');
      });
    let timer: NodeJS.Timeout | undefined;
    app.addHook('onListen', async () => {
      await cleanup();
      timer = setInterval(cleanup, 60_000).unref();
    });
    app.addHook('onClose', async () => clearInterval(timer));
  }
  app.register(trialsRouter, { db, trialBotUsername });
  app.register(leadsRouter, { db, prefix: '/leads' });
  app.register(statsRouter, { db, timezone, prefix: '/stats' });
};
