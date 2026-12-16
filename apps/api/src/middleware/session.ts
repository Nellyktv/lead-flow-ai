import { createHmac } from 'node:crypto';
import { sign, unsign } from '@fastify/cookie';
import type {
  FastifyReply,
  FastifyRequest,
  onRequestAsyncHookHandler,
} from 'fastify';
import { panelRoleSchema, type PanelRole } from 'shared';
import { TRIAL_TTL_SECONDS } from '../service/trial-service.js';
import { hashSecret } from '../utils/compare-secret.js';

const SESSION_COOKIE = 'lead_flow_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MS_PER_SECOND = 1000;
const OWNER_SIGNING_CONTEXT = 'lead-flow:panel:owner:';

export const TRIAL_DECORATOR = 'panelTrial';
export const SESSION_ROLE_DECORATOR = 'panelRole';

export const createSessionSigner = (
  sessionSecret: string,
  ownerPassword: string,
) => {
  const ownerKey = createHmac('sha256', sessionSecret)
    .update(OWNER_SIGNING_CONTEXT)
    .update(hashSecret(ownerPassword))
    .digest();
  const keyFor = (value: string) =>
    value.startsWith('owner:') ? ownerKey : sessionSecret;

  return {
    sign: (value: string) => sign(value, keyFor(value)),
    unsign: (value: string) => unsign(value, keyFor(value)),
  };
};

const cookieOptions = () =>
  ({
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
  }) as const;

export const setSession = (reply: FastifyReply, role: PanelRole) => {
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * MS_PER_SECOND;
  return reply.setCookie(SESSION_COOKIE, `${role}:${expiresAt}`, {
    ...cookieOptions(),
    signed: true,
    maxAge: SESSION_TTL_SECONDS,
  });
};

export const setTrialSession = (
  reply: FastifyReply,
  code: string,
  expiresAt: Date,
) =>
  reply.setCookie(SESSION_COOKIE, `demo:${expiresAt.getTime()}:${code}`, {
    ...cookieOptions(),
    signed: true,
    maxAge: TRIAL_TTL_SECONDS,
  });

export const getTrialCode = (request: FastifyRequest) =>
  request.getDecorator<string | null>(TRIAL_DECORATOR);

export const clearSession = (reply: FastifyReply) =>
  reply.clearCookie(SESSION_COOKIE, cookieOptions());

export const getSessionRole = (request: FastifyRequest) =>
  request.getDecorator<PanelRole>(SESSION_ROLE_DECORATOR);

export const readSession = (request: FastifyRequest) => {
  const cookie = request.cookies[SESSION_COOKIE];
  if (cookie) {
    const { valid, value } = request.unsignCookie(cookie);
    if (valid) {
      const [rawRole, expiry, trial] = value.split(':');
      const role = panelRoleSchema.safeParse(rawRole);
      const expiresAt = Number(expiry);
      if (
        role.success &&
        Number.isSafeInteger(expiresAt) &&
        expiresAt > Date.now()
      ) {
        request.setDecorator(SESSION_ROLE_DECORATOR, role.data);
        if (trial && role.data === 'demo')
          request.setDecorator(TRIAL_DECORATOR, trial);
        return role.data;
      }
    }
  }
  return null;
};

export const requireSession: onRequestAsyncHookHandler = async (
  request,
  reply,
) => {
  if (!readSession(request))
    await reply.code(401).send({ error: 'unauthorized' });
};

export const requireOwner: onRequestAsyncHookHandler = async (
  request,
  reply,
) => {
  if (getSessionRole(request) !== 'owner')
    await reply.code(403).send({ error: 'forbidden' });
};
