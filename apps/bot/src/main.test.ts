import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { OWNER_ID, SERVICE_TOKEN, TOKEN } from './test/telegram-fixtures.js';

const readDoc = (file: string) =>
  readFileSync(new URL(`../../../docs/${file}`, import.meta.url), 'utf8');

it('documents sequential demo polling and the runner decision for deployment', () => {
  const decision = readDoc('РЕШЕНИЯ.md')
    .split(/^## /mu)
    .find((section) => section.startsWith('Р6.'));
  const deployment = readDoc('ПЛАН.md')
    .split(/^### /mu)
    .find((section) => section.startsWith('Шаг 11.'));

  expect(decision).toEqual(expect.stringMatching(/последовательн/iu));
  expect(deployment).toEqual(expect.stringMatching(/раннер|runner/iu));
});

it('requests message and callback updates in production polling', async () => {
  const start = vi.fn().mockResolvedValue(undefined);
  vi.doMock('./bot.js', () => ({ createBot: () => ({ start }) }));
  vi.stubEnv('BOT_SERVICE_TOKEN', SERVICE_TOKEN);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', TOKEN);
  vi.stubEnv('OWNER_TELEGRAM_ID', String(OWNER_ID));
  vi.stubEnv('DEBUG', '');

  try {
    await import('./main.js');

    expect(start).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        allowed_updates: expect.arrayContaining(['message', 'callback_query']),
      }),
    );
  } finally {
    vi.unstubAllEnvs();
    vi.doUnmock('./bot.js');
  }
});
