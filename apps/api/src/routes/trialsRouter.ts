import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { NEW_LEAD_START_PAYLOAD } from 'shared';
import {
  createLeadsController,
  notFound,
} from '../controllers/LeadsController.js';
import { requireSameOrigin } from '../middleware/sameOrigin.js';
import {
  getSessionRole,
  getTrialCode,
  readSession,
  requireSession,
  setTrialSession,
} from '../middleware/session.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { changeStatus } from '../service/lead-service.js';
import {
  getLead,
  getLeads,
  visibleTrials,
} from '../service/panel-leads-service.js';
import {
  createTrialLimiter,
  issueTrial,
  trialId,
} from '../service/trial-service.js';
import { getClientIp } from '../utils/client-ip.js';
import { detailRequestSchema, statusRequestSchema } from './leadsRouter.js';

export type TrialBot = string | (() => Promise<string>);
interface TrialOptions {
  db: PrismaClient;
  trialBotUsername?: TrialBot;
  cloudflare: boolean;
}
const EMPTY = { connected: false, url: null, items: [] };

const scopeFor = (request: FastifyRequest) => {
  if (getSessionRole(request) === 'owner') return visibleTrials();
  const code = getTrialCode(request);
  return code ? visibleTrials(trialId(code)) : null;
};

export const trialsRouter: FastifyPluginAsync<TrialOptions> = async (
  app,
  { db, trialBotUsername, cloudflare },
) => {
  const username = async () => {
    const value =
      typeof trialBotUsername === 'function'
        ? await trialBotUsername().catch(() => undefined)
        : trialBotUsername;
    return value && /^[a-zA-Z0-9_]{5,32}$/u.test(value) ? value : null;
  };
  const allowTrial = createTrialLimiter();
  app.post(
    '/auth/trial',
    { onRequest: requireSameOrigin },
    async (request, reply) => {
      if (readSession(request) === 'owner')
        return reply.code(409).send({ error: 'owner_session' });
      if (!allowTrial(getClientIp(request, cloudflare)))
        return reply.code(429).send({ error: 'rate_limited' });
      if (!(await username()))
        return reply.code(503).send({ error: 'unavailable' });
      const { code, expiresAt } = await issueTrial(db);
      return setTrialSession(reply, code, expiresAt).send({ role: 'demo' });
    },
  );

  app.get('/trials', { onRequest: requireSession }, async (request, reply) => {
    const scope = scopeFor(request);
    if (!scope) return EMPTY;
    const code = getTrialCode(request);
    if (code) {
      const trial = await db.demoTrial.findFirst({
        where: { id: trialId(code), expiresAt: { gt: new Date() } },
        select: { clientId: true, activeFor: true },
      });
      if (!trial) return EMPTY;
      if (!trial.clientId) {
        const name = await username();
        if (!name) return reply.code(503).send({ error: 'unavailable' });
        return { ...EMPTY, url: `https://t.me/${name}?start=${code}` };
      }
      const { items } = await getLeads(db, scope);
      const connected = Boolean(trial.activeFor);
      const name = connected && items.length > 0 ? await username() : null;
      return {
        items,
        connected,
        url: name
          ? `https://t.me/${name}?start=${NEW_LEAD_START_PAYLOAD}`
          : null,
      };
    }
    return { ...EMPTY, ...(await getLeads(db, scope)) };
  });

  const controllerFor = (request: FastifyRequest) => {
    const scope = scopeFor(request);
    if (!scope) return null;
    return createLeadsController({
      getLeads: () => getLeads(db, scope),
      getLead: (_role, id) => getLead(db, scope, id),
      changeStatus: (id, status) => changeStatus(db, id, status, scope),
    });
  };
  app.get(
    '/trials/:id',
    { onRequest: requireSession },
    validateRequest(
      detailRequestSchema,
      ({ params }, reply, request) =>
        controllerFor(request)?.detail(
          getSessionRole(request),
          params.id,
          reply,
        ) ?? notFound(reply),
    ),
  );
  app.patch(
    '/trials/:id/status',
    { onRequest: [requireSession, requireSameOrigin] },
    validateRequest(
      statusRequestSchema,
      ({ params, body }, reply, request) =>
        controllerFor(request)?.changeStatus(params.id, body.status, reply) ??
        notFound(reply),
    ),
  );
};
