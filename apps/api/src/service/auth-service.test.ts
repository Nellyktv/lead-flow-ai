import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthService } from './auth-service.js';

const OWNER_PASSWORD = 'test-owner-password';
const INVALID_PASSWORD = 'incorrect-password';
const FAILURE_STORE_LIMIT = 10_000;
const RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
const RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_SECONDS * 1000;
const FIRST_CLIENT = 'test-client-0';
const NEW_CLIENT = 'new-test-client';

const fillFailureStore = (auth: ReturnType<typeof createAuthService>) => {
  for (let client = 0; client < FAILURE_STORE_LIMIT; client++) {
    auth.login(`test-client-${client}`, INVALID_PASSWORD);
  }
};

describe('память ограничителя входа', () => {
  afterEach(() => vi.useRealTimers());

  it('отклоняет новый ключ в заполненном хранилище и продолжает учитывать прежние', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const auth = createAuthService(OWNER_PASSWORD);
    fillFailureStore(auth);

    expect(auth.login(NEW_CLIENT, INVALID_PASSWORD)).toMatchObject({
      outcome: 'rate_limited',
      retryAfterSeconds: RATE_LIMIT_WINDOW_SECONDS,
    });
    expect(auth.login(FIRST_CLIENT, INVALID_PASSWORD)).toMatchObject({
      outcome: 'invalid_password',
    });
  });

  it('освобождает место под новый ключ до очередной плановой очистки', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const auth = createAuthService(OWNER_PASSWORD);
    const now = Date.now();
    fillFailureStore(auth);

    vi.setSystemTime(now + RATE_LIMIT_WINDOW_MS - 1);
    auth.login(FIRST_CLIENT, INVALID_PASSWORD);
    vi.setSystemTime(now + RATE_LIMIT_WINDOW_MS);

    expect(auth.login(NEW_CLIENT, INVALID_PASSWORD)).toMatchObject({
      outcome: 'invalid_password',
    });
  });
});
