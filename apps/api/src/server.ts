import { isIP } from 'node:net';
import { telegramIdSchema } from 'shared';
import { z } from 'zod';
import type { RenderOptions } from './routes/renderRouter.js';
import { createApp } from './app.js';
import { createLlmClient } from './integrations/llm/index.js';
import { panelCredentialsSchema } from './schemas/panel-credentials.schema.js';

const LOCAL_HOST = '127.0.0.1';
const LOCAL_PORT = 3100;
const MAX_PORT = 65_535;
const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;
const requiredText = z.string().trim().min(1);
const envInteger = requiredText.regex(/^\d+$/u).transform(Number);
const startupEnvSchema = z.object({
  DATABASE_URL: requiredText.regex(/^postgres(?:ql)?:\/\//u).pipe(z.url()),
  OWNER_TELEGRAM_ID: requiredText.refine(
    (owner) => telegramIdSchema.safeParse(owner).success,
  ),
  BOT_SERVICE_TOKEN: requiredText,
  OWNER_PASSWORD: panelCredentialsSchema.shape.ownerPassword,
  SESSION_SECRET: panelCredentialsSchema.shape.sessionSecret,
  TRUST_PROXY_HOPS: envInteger.pipe(z.int().nonnegative()).default(0),
  TRUST_PROXY_IP: requiredText.refine((value) => isIP(value) !== 0).optional(),
  HOST: requiredText.default(LOCAL_HOST),
  PORT: envInteger.pipe(z.int().min(1).max(MAX_PORT)).default(LOCAL_PORT),
});

export const start = async (render?: RenderOptions) => {
  const {
    HOST: host,
    PORT: port,
    OWNER_PASSWORD: ownerPassword,
    SESSION_SECRET: sessionSecret,
    TRUST_PROXY_HOPS: trustProxy,
    TRUST_PROXY_IP: trustProxyIp,
  } = startupEnvSchema.parse(process.env);
  const app = createApp({
    render,
    llm: createLlmClient(process.env),
    panel: { ownerPassword, sessionSecret },
    trustProxy,
    trustProxyIp,
  });

  let closing: Promise<void> | undefined;
  const stop = () => {
    for (const signal of SHUTDOWN_SIGNALS) process.removeListener(signal, stop);
    closing ??= app.close().catch(() => {
      console.error('API shutdown failed');
      process.exitCode = 1;
    });
    return closing;
  };
  for (const signal of SHUTDOWN_SIGNALS) process.once(signal, stop);

  try {
    const address = await app.listen({ host, port });
    console.info(`API listening on ${address}`);
  } catch (error) {
    await stop();
    throw error;
  }
};
