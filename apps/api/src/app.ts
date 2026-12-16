import Fastify, { LogController, type FastifyServerOptions } from 'fastify';
import { telegramIdSchema } from 'shared';
import { loadStudioConfig } from './business-config.js';
import { getDb } from './db.js';
import { createLlmClient, type LlmClient } from './integrations/llm/index.js';
import { startOutbox } from './integrations/n8n/outbox.js';
import { botRouter, type BotOptions } from './routes/botRouter.js';
import { n8nRouter, type N8nOptions } from './routes/n8nRouter.js';
import { renderRouter, type RenderOptions } from './routes/renderRouter.js';
import { panelRouter } from './routes/panelRouter.js';
import type { PanelCredentials } from './schemas/panel-credentials.schema.js';
import { REMINDER_AFTER_WORKING_HOURS } from './service/reminder-service.js';
import { createTrustProxy } from './utils/trust-proxy.js';

interface AppOptions extends Omit<FastifyServerOptions, 'trustProxy'> {
  render?: RenderOptions;
  bot?: BotOptions;
  llm?: LlmClient;
  n8n?: N8nOptions;
  panel?: PanelCredentials & {
    db?: ReturnType<typeof getDb>;
    trialBotUsername?: string;
  };
  trustProxy?: number;
  trustProxyIp?: string;
}

type GetBusinessContext = () => {
  db: ReturnType<typeof getDb>;
  config: ReturnType<typeof loadStudioConfig>;
};

const getBotOptions = (
  getBusinessContext: GetBusinessContext,
  client?: LlmClient,
): BotOptions | undefined => {
  const serviceToken = process.env.BOT_SERVICE_TOKEN?.trim();
  if (!serviceToken) return undefined;

  let llm = client;
  return {
    ...getBusinessContext(),
    serviceToken,
    ownerTelegramId: telegramIdSchema.safeParse(
      process.env.OWNER_TELEGRAM_ID?.trim(),
    ).data,
    llm: {
      async chat(request) {
        llm ??= createLlmClient(process.env);
        return llm.chat(request);
      },
    },
  };
};

const getN8nOptions = (
  getBusinessContext: GetBusinessContext,
): N8nOptions | undefined => {
  const serviceToken = process.env.N8N_SERVICE_TOKEN?.trim();
  if (!serviceToken) return undefined;

  return {
    ...getBusinessContext(),
    serviceToken,
    webhookUrl: process.env.N8N_WEBHOOK_URL?.trim(),
    reminderAfterWorkingHours: REMINDER_AFTER_WORKING_HOURS,
  };
};

export const createApp = ({
  render,
  bot,
  llm,
  n8n,
  panel,
  trustProxy = 0,
  trustProxyIp,
  ...options
}: AppOptions = {}) => {
  let context: ReturnType<GetBusinessContext> | undefined;
  let config: ReturnType<typeof loadStudioConfig> | undefined;
  const getConfig = () => (config ??= loadStudioConfig());
  const getBusinessContext: GetBusinessContext = () =>
    (context ??= { config: getConfig(), db: getDb() });
  const botOptions = bot ?? getBotOptions(getBusinessContext, llm);
  const n8nOptions = n8n ?? getN8nOptions(getBusinessContext);
  const app = Fastify({
    ...options,
    trustProxy: createTrustProxy(trustProxy, trustProxyIp),
    logController: new LogController({ disableRequestLogging: true }),
  });
  if (render) app.register(renderRouter, render);
  if (botOptions) {
    app.register(botRouter, { ...botOptions, prefix: '/bot' });
  }
  if (panel) {
    app.register(panelRouter, {
      trialBotUsername:
        render?.trialBotUsername ?? process.env.TELEGRAM_BOT_USERNAME,
      ...panel,
      prefix: render ? '/api' : '',
      cloudflare: Boolean(render),
      db: panel.db ?? getBusinessContext().db,
      timezone: getConfig().workingHours.timezone,
    });
  }

  let stopOutbox: ReturnType<typeof startOutbox> | undefined;
  const serviceToken = n8nOptions?.serviceToken.trim();
  if (n8nOptions && serviceToken) {
    app.register(n8nRouter, { ...n8nOptions, serviceToken, prefix: '/n8n' });
    const { webhookUrl, db } = n8nOptions;
    if (webhookUrl) {
      app.addHook('onReady', async () => {
        stopOutbox = startOutbox(db, { webhookUrl, serviceToken }, () => {
          app.log.error('Outbox processing failed');
        });
      });
    }
  }

  app.addHook('onClose', async () => {
    await stopOutbox?.();
    await context?.db.$disconnect();
  });
  return app;
};
