import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getDb } from '../apps/api/src/db.ts';
import { loadStudioConfig } from '../apps/api/src/business-config.ts';
import { refreshDemoLeads } from '../apps/api/prisma/refresh-demo.ts';
import { start } from '../apps/api/src/server.ts';

const DEMO_CHECK_INTERVAL_MS = 60 * 60 * 1000;

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('Missing configuration');
  return value;
};

const run = async () => {
  const port = Number(required('PORT'));
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    process.env.NODE_ENV !== 'production' ||
    process.env.HOST !== '0.0.0.0'
  )
    throw new Error('Invalid server environment');
  const token = required('TELEGRAM_BOT_TOKEN');
  const serviceToken = required('BOT_SERVICE_TOKEN');
  const ownerTelegramId = required('OWNER_TELEGRAM_ID');
  const webhookSecret = createHmac('sha256', serviceToken)
    .update('lead-flow:telegram:webhook:v1')
    .digest('hex');

  process.env.DEBUG = '-grammy:*';
  const { createBot } = await import('../apps/bot/src/bot.ts');
  const bot = createBot({
    token,
    serviceToken,
    ownerTelegramId,
    apiBaseUrl: 'http://127.0.0.1:' + port,
  });
  const db = getDb();
  try {
    const refreshDemo = () =>
      refreshDemoLeads(db, loadStudioConfig(), {
        allowCreate: process.env.SEED_DEMO === '1',
      });
    await refreshDemo();
    setInterval(() => {
      refreshDemo().catch(() => console.error('Demo refresh failed'));
    }, DEMO_CHECK_INTERVAL_MS).unref();
    console.info('Lead Flow database ready');
    await start({
      dist: fileURLToPath(new URL('../apps/web/dist/', import.meta.url)),
      webhookSecret,
      trialBotUsername: async () => {
        await bot.init();
        return bot.botInfo.username;
      },
      handleUpdate: async (update) => {
        await bot.init();
        await bot.handleUpdate(update);
      },
    });
  } catch (error) {
    await db.$disconnect();
    throw error;
  }
};

try {
  await run();
} catch (error) {
  const code = error?.code;
  const diagnostic =
    typeof code === 'string' &&
    /^(P\d{4}|\d{5}|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ENOENT|ERR_MODULE_NOT_FOUND|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN)$/u.test(
      code,
    )
      ? code
      : 'configuration or connection';
  console.error('Lead Flow startup failed', diagnostic);
  process.exitCode = 1;
}
