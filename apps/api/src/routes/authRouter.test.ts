import { describe, expect, it, vi } from 'vitest';
import { usePanelFixture } from '../test/panel-fixtures.js';

const SESSION_URL = '/auth/session';
const COOKIE_NAME = 'lead_flow_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const ATTEMPT_LIMIT = 5;
const INVALID_PASSWORD = 'incorrect-password';

describe('сессия панели', () => {
  const panel = usePanelFixture();

  it('открывает сессию владелицы и отправляет защищённую cookie на восемь часов', async () => {
    const login = await panel.login();

    expect(login.statusCode).toBe(200);
    expect(login.json()).toEqual({ role: 'owner' });
    expect(login.cookies).toEqual([
      expect.objectContaining({
        name: COOKIE_NAME,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
        maxAge: SESSION_TTL_SECONDS,
      }),
    ]);
    const session = await panel.app.inject({
      url: SESSION_URL,
      headers: panel.sessionHeaders(login),
    });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ role: 'owner' });
  });

  it('открывает демо-сессию без пароля', async () => {
    const demo = await panel.demo();

    expect(demo.statusCode).toBe(200);
    expect(demo.json()).toEqual({ role: 'demo' });
    const session = await panel.app.inject({
      url: SESSION_URL,
      headers: panel.sessionHeaders(demo),
    });
    expect(session.json()).toEqual({ role: 'demo' });
  });

  it.each([
    ['https://panel.test', 200],
    ['http://panel.test', 403],
    ['https://other.test', 403],
  ] as const)(
    'проверяет полный origin браузерного POST (%s)',
    async (origin, status) => {
      const response = await panel.app.inject({
        method: 'POST',
        url: '/auth/demo',
        headers: { host: 'panel.test', origin },
      });
      expect(response.statusCode).toBe(status);
    },
  );

  it('отклоняет cookie с нарушенной подписью', async () => {
    const demo = await panel.demo();
    const { cookie } = panel.sessionHeaders(demo);
    const response = await panel.app.inject({
      url: SESSION_URL,
      headers: { cookie: `${cookie}invalid` },
    });

    expect(response.statusCode).toBe(401);
  });

  it.each([
    {
      name: 'пароль',
      ownerPassword: 'changed-panel-password',
      demoStatus: 200,
    },
    {
      name: 'секрет подписи',
      sessionSecret: 'changed-session-secret-for-inject-only',
      demoStatus: 401,
    },
  ])(
    'отзывает сессию владелицы при смене настройки ($name)',
    async ({ ownerPassword, sessionSecret, demoStatus }) => {
      const login = await panel.login();
      const demo = await panel.demo();

      await panel.restart({ ownerPassword, sessionSecret });

      const previousOwner = await panel.app.inject({
        url: SESSION_URL,
        headers: panel.sessionHeaders(login),
      });
      expect(previousOwner.statusCode).toBe(401);
      const previousDemo = await panel.app.inject({
        url: SESSION_URL,
        headers: panel.sessionHeaders(demo),
      });
      expect(previousDemo.statusCode).toBe(demoStatus);

      const freshLogin = await panel.login(ownerPassword);
      const currentOwner = await panel.app.inject({
        url: SESSION_URL,
        headers: panel.sessionHeaders(freshLogin),
      });
      expect(currentOwner.json()).toEqual({ role: 'owner' });
    },
  );

  it('отклоняет прежнюю cookie после истечения срока на сервере', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const login = await panel.login();
    const now = Date.now();
    vi.setSystemTime(now + SESSION_TTL_SECONDS * 1000 + 1);
    const response = await panel.app.inject({
      url: SESSION_URL,
      headers: panel.sessionHeaders(login),
    });

    expect(response.statusCode).toBe(401);
  });

  it('сбрасывает cookie сессии при выходе', async () => {
    const login = await panel.login();
    const logout = await panel.app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: panel.sessionHeaders(login),
    });

    expect(logout.statusCode).toBe(204);
    expect(logout.cookies).toEqual([
      expect.objectContaining({ name: COOKIE_NAME, value: '' }),
    ]);
    expect((await panel.app.inject(SESSION_URL)).statusCode).toBe(401);
  });

  it('отклоняет неверный пароль без сессии', async () => {
    const response = await panel.login(INVALID_PASSWORD);

    expect(response.statusCode).toBe(401);
    expect(response.cookies).toEqual([]);
  });

  it('сбрасывает ошибки IP после входа и отсчитывает пять попыток заново', async () => {
    for (let attempt = 1; attempt < ATTEMPT_LIMIT; attempt++) {
      expect((await panel.login(INVALID_PASSWORD)).statusCode).toBe(401);
    }
    expect((await panel.login()).statusCode).toBe(200);

    for (let attempt = 1; attempt < ATTEMPT_LIMIT; attempt++) {
      expect((await panel.login(INVALID_PASSWORD)).statusCode).toBe(401);
    }
    expect((await panel.login(INVALID_PASSWORD)).statusCode).toBe(429);
  });

  it('блокирует пятую ошибку и разрешает вход после 15 минут', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const now = Date.now();
    for (let attempt = 1; attempt < ATTEMPT_LIMIT; attempt++) {
      expect((await panel.login(INVALID_PASSWORD)).statusCode).toBe(401);
    }
    const limited = await panel.login(INVALID_PASSWORD);

    expect(limited.statusCode).toBe(429);
    expect(limited.cookies).toEqual([]);
    expect((await panel.login()).statusCode).toBe(429);

    vi.setSystemTime(now + RATE_LIMIT_WINDOW_MS);
    expect((await panel.login()).statusCode).toBe(200);
  });
});
