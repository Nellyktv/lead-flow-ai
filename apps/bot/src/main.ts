import { telegramIdSchema } from 'shared';

const LOCAL_API_BASE_URL = 'http://127.0.0.1:3100';

try {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const serviceToken = process.env.BOT_SERVICE_TOKEN?.trim();
  const owner = telegramIdSchema.safeParse(
    process.env.OWNER_TELEGRAM_ID?.trim(),
  );
  if (!token || !serviceToken || !owner.success)
    throw new Error('Invalid Telegram bot environment');

  // grammY may print raw transport errors when debug logging is enabled.
  process.env.DEBUG = [process.env.DEBUG, '-grammy:*']
    .filter(Boolean)
    .join(',');
  const { createBot } = await import('./bot.js');
  const bot = createBot({
    token,
    serviceToken,
    ownerTelegramId: owner.data,
    apiBaseUrl: process.env.API_BASE_URL?.trim() || LOCAL_API_BASE_URL,
  });

  const stop = () => {
    void bot.stop().catch(() => console.error('Telegram polling stop failed'));
  };
  await bot.start({
    allowed_updates: ['message', 'callback_query'],
    onStart: () => {
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      console.info('Telegram polling started');
    },
  });
} catch {
  console.error('Telegram bot startup or polling failed');
  process.exitCode = 1;
}
