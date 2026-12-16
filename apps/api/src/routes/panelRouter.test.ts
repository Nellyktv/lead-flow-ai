import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db.js';
import { panelRouter } from './panelRouter.js';

const OWNER_PASSWORD = 'synthetic-panel-password';
const ATTEMPT_LIMIT = 5;
const VISITOR = '192.0.2.20';
const OWNER = '192.0.2.30';

describe('адрес посетителя при входе в панель', () => {
  let db: ReturnType<typeof createDb>;

  beforeEach(() => {
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
  });

  afterEach(async () => {
    await db.$disconnect();
  });

  it.each([
    ['за Cloudflare различает посетителей', true, OWNER, 200],
    ['за Cloudflare блокирует того же посетителя', true, VISITOR, 429],
    ['без Cloudflare не доверяет заголовку', false, OWNER, 429],
  ])('%s', async (_name, cloudflare, ownerIp, status) => {
    const app = Fastify();
    await app.register(panelRouter, {
      db,
      cloudflare,
      ownerPassword: OWNER_PASSWORD,
      sessionSecret: 'synthetic-session-secret-of-32-chars',
      timezone: 'Europe/Minsk',
    });
    const login = (ip: string, password: string) =>
      app.inject({
        method: 'POST',
        url: '/auth/login',
        headers: { 'cf-connecting-ip': ip },
        payload: { password },
      });
    try {
      for (let attempt = 0; attempt < ATTEMPT_LIMIT; attempt++)
        await login(VISITOR, 'incorrect-password');

      expect((await login(ownerIp, OWNER_PASSWORD)).statusCode).toBe(status);
    } finally {
      await app.close();
    }
  });
});
