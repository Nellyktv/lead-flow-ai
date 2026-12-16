import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';

const { listen, close } = vi.hoisted(() => ({
  listen: vi.fn(async () => 'http://127.0.0.1:3100'),
  close: vi.fn(async () => undefined),
}));

vi.mock('./app.js', () => ({ createApp: vi.fn(() => ({ listen, close })) }));

const TEST_ENV = {
  BOT_SERVICE_TOKEN: 'test-service-token',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  OWNER_TELEGRAM_ID: '99999991',
  OWNER_PASSWORD: 'test-panel-password',
  SESSION_SECRET: 'a'.repeat(32),
  TRUST_PROXY_HOPS: undefined,
  TRUST_PROXY_IP: undefined,
  LLM_PROVIDER: 'gemini',
  LLM_MODEL: 'test-model',
  GEMINI_API_KEY: 'test-key',
  DEEPSEEK_API_KEY: undefined,
  LLM_TIMEOUT_MS: undefined,
  LLM_MAX_RETRIES: undefined,
  HOST: undefined,
  PORT: undefined,
};

const TERMINATION_SIGNALS = ['SIGTERM', 'SIGINT'] as const;
const getSignalListeners = () =>
  TERMINATION_SIGNALS.map((signal) => ({
    signal,
    listeners: process.listeners(signal),
  }));

describe('запуск API', () => {
  let initialListeners: ReturnType<typeof getSignalListeners>;
  let initialExitCode: typeof process.exitCode;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    initialListeners = getSignalListeners();
    initialExitCode = process.exitCode;
    process.exitCode = undefined;
    for (const [name, value] of Object.entries(TEST_ENV))
      vi.stubEnv(name, value);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    for (const { signal, listeners } of initialListeners) {
      for (const listener of process.listeners(signal)) {
        if (!listeners.includes(listener))
          process.removeListener(signal, listener);
      }
    }
    process.exitCode = initialExitCode;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    ['DATABASE_URL', undefined],
    ['DATABASE_URL', 'invalid'],
    ['OWNER_TELEGRAM_ID', undefined],
    ['OWNER_TELEGRAM_ID', 'invalid'],
    ['OWNER_PASSWORD', undefined],
    ['OWNER_PASSWORD', '   '],
    ['SESSION_SECRET', undefined],
    ['SESSION_SECRET', 'a'.repeat(31)],
    ['TRUST_PROXY_HOPS', 'true'],
    ['TRUST_PROXY_HOPS', '-1'],
    ['TRUST_PROXY_HOPS', '1.5'],
    ['TRUST_PROXY_IP', 'invalid'],
    ['LLM_PROVIDER', 'unknown'],
    ['GEMINI_API_KEY', undefined],
    ['LLM_MODEL', undefined],
    ['LLM_PROVIDER', 'deepseek'],
  ] as const)(
    'отклоняет некорректную настройку %s до запуска',
    async (name, value) => {
      vi.stubEnv(name, value);

      await import('./main.js');

      expect(createApp).not.toHaveBeenCalled();
      expect(listen).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    },
  );

  it.each([
    [undefined, 0],
    ['1', 1],
  ] as const)(
    'передаёт число доверенных прокси при TRUST_PROXY_HOPS=%s',
    async (value, hops) => {
      vi.stubEnv('TRUST_PROXY_HOPS', value);

      await import('./main.js');

      expect(createApp).toHaveBeenCalledWith(
        expect.objectContaining({ trustProxy: hops }),
      );
    },
  );

  it('передаёт адрес доверенного прокси из окружения', async () => {
    const proxyIp = '192.0.2.10';
    vi.stubEnv('TRUST_PROXY_HOPS', '1');
    vi.stubEnv('TRUST_PROXY_IP', proxyIp);

    await import('./main.js');

    expect(createApp).toHaveBeenCalledWith(
      expect.objectContaining({ trustProxy: 1, trustProxyIp: proxyIp }),
    );
  });

  it.each(TERMINATION_SIGNALS)('закрывает приложение по %s', async (signal) => {
    await import('./main.js');

    expect(createApp).toHaveBeenCalledWith(
      expect.objectContaining({
        panel: expect.objectContaining({
          ownerPassword: TEST_ENV.OWNER_PASSWORD,
          sessionSecret: TEST_ENV.SESSION_SECRET,
        }),
      }),
    );
    expect(listen).toHaveBeenCalledWith({ host: '127.0.0.1', port: 3100 });
    const beforeStartup = initialListeners.find(
      (entry) => entry.signal === signal,
    )?.listeners;
    const listener = process
      .listeners(signal)
      .find((callback) => !beforeStartup?.includes(callback));
    expect(listener).toBeTypeOf('function');

    await listener?.(signal);

    expect(close).toHaveBeenCalledTimes(1);
  });

  it('читает HOST и PORT для DeepSeek без ключа Gemini', async () => {
    vi.stubEnv('HOST', '0.0.0.0');
    vi.stubEnv('PORT', '4000');
    vi.stubEnv('LLM_PROVIDER', 'deepseek');
    vi.stubEnv('GEMINI_API_KEY', undefined);
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-other-key');

    await import('./main.js');

    expect(listen).toHaveBeenCalledWith({ host: '0.0.0.0', port: 4000 });
  });
});
