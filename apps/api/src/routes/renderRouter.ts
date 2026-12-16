import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { compareSecret } from '../utils/compare-secret.js';
import { setServiceErrorHandler } from '../middleware/serviceError.js';

export interface RenderOptions {
  trialBotUsername?: () => Promise<string>;
  dist: string;
  webhookSecret: string;
  handleUpdate: (body: unknown) => Promise<void>;
}

const updateSchema = z.looseObject({ update_id: z.int().nonnegative() });
const PANEL_ROUTES = [
  '/',
  '/login',
  '/leads',
  '/leads/:id',
  '/trials/:id',
  '/stats',
];

export const renderRouter: FastifyPluginAsync<RenderOptions> = async (
  app,
  { dist, webhookSecret, handleUpdate },
) => {
  if (!/^[\w-]{1,256}$/u.test(webhookSecret))
    throw new Error('Invalid webhook secret');
  const matches = compareSecret(webhookSecret);
  const html = await readFile(join(dist, 'index.html'));
  setServiceErrorHandler(app, 'Panel or webhook unavailable');
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    return payload;
  });
  app.get('/healthz', async () => ({ ok: true }));
  for (const path of PANEL_ROUTES)
    app.get(path, async (_req, reply) =>
      reply
        .type('text/html; charset=utf-8')
        .header('Cache-Control', 'no-cache')
        .send(html),
    );

  // Регистрируем только собранные ресурсы. Путь из запроса не попадает в файловую систему.
  const assets = join(dist, 'assets');
  for (const asset of await readdir(assets, { withFileTypes: true })) {
    if (!asset.isFile() || !/^[\w.-]+\.(js|css)$/u.test(asset.name)) continue;
    const data = await readFile(join(assets, asset.name));
    const type = asset.name.endsWith('.js') ? 'text/javascript' : 'text/css';
    app.get('/assets/' + asset.name, async (_req, reply) =>
      reply
        .type(type)
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .send(data),
    );
  }

  let pending = Promise.resolve();
  app.post(
    '/telegram',
    {
      onRequest: async (req, reply) => {
        const header = req.headers['x-telegram-bot-api-secret-token'];
        if (typeof header !== 'string' || !matches(header))
          return reply.code(403).send({ error: 'forbidden' });
      },
    },
    async (req, reply) => {
      const update = updateSchema.safeParse(req.body);
      if (!update.success)
        return reply.code(400).send({ error: 'invalid_request' });
      const task = pending.then(() => handleUpdate(update.data));
      pending = task.catch(() => undefined);
      try {
        await task;
        return { ok: true };
      } catch {
        return reply.code(503).send({ error: 'unavailable' });
      }
    },
  );
};
