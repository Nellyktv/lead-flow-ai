import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '../db.js';
import { startTrialCleanup } from '../service/trial-service.js';
import { createDeferred } from '../test/bot-postgres-fixtures.js';
import { TEST_PANEL_PASSWORD } from '../test/panel-fixtures.js';
import { panelRouter } from './panelRouter.js';

const MINUTE = 60_000;
const IP_LIMIT = 5;
const VISITOR = '192.0.2.1';
const OTHER = '192.0.2.2';

describe('защита персонального демо', () => {
  let db: ReturnType<typeof createDb>;
  let app: ReturnType<typeof Fastify>;

  beforeEach(() => {
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    app = Fastify();
    const trial = {
      id: 'test-trial',
      clientId: null,
      activeFor: null,
      activationUpdateId: null,
      expiresAt: new Date(Date.now() + MINUTE),
    };
    vi.spyOn(db.demoTrial, 'create').mockResolvedValue(trial);
    vi.spyOn(db.demoTrial, 'findFirst').mockResolvedValue(trial);
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await app.close();
    await db.$disconnect();
  });

  const setup = async (cloudflare: boolean) => {
    await app.register(panelRouter, {
      db,
      cloudflare,
      ownerPassword: TEST_PANEL_PASSWORD,
      sessionSecret: 'synthetic-session-secret-of-32-chars',
      timezone: 'Europe/Minsk',
      trialBotUsername: 'TestTrialBot',
    });
  };
  const request = (ip: string, remoteAddress = '127.0.0.1') =>
    app.inject({
      method: 'POST',
      url: '/auth/trial',
      remoteAddress,
      headers: { 'cf-connecting-ip': ip },
    });

  it.each(['owner', 'demo'] as const)(
    'не перезаписывает появившуюся в другой вкладке сессию %s при входе по ссылке',
    async (role) => {
      await setup(false);
      const session =
        role === 'owner'
          ? await app.inject({
              method: 'POST',
              url: '/auth/login',
              payload: { password: TEST_PANEL_PASSWORD },
            })
          : await request(VISITOR);
      const [cookie] = session.cookies;
      const response = await app.inject({
        method: 'POST',
        url: '/auth/demo',
        cookies: { [cookie.name]: cookie.value },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ role });
      expect(response.cookies).toEqual([]);
    },
  );

  it('после лимита одного адреса другой получает сессию и ссылку', async () => {
    await setup(true);
    for (let n = 0; n < IP_LIMIT; n++)
      expect((await request(VISITOR)).statusCode).toBe(200);
    for (let n = 0; n < 60; n++)
      expect((await request(VISITOR)).statusCode).toBe(429);
    const other = await request(OTHER);
    expect(other.statusCode).toBe(200);
    const [cookie] = other.cookies;
    const panel = await app.inject({
      url: '/trials',
      cookies: { [cookie.name]: cookie.value },
    });
    expect(panel.json().url).toMatch(
      /^https:\/\/t\.me\/TestTrialBot\?start=trial_/u,
    );
    expect(db.demoTrial.create).toHaveBeenCalledTimes(IP_LIMIT + 1);
  });

  it('вне Cloudflare использует адрес соединения и игнорирует подмену заголовка', async () => {
    await setup(false);
    for (let n = 0; n < IP_LIMIT; n++) await request(VISITOR, VISITOR);
    expect((await request(OTHER, VISITOR)).statusCode).toBe(429);
    expect((await request(VISITOR, OTHER)).statusCode).toBe(200);
  });

  it('сохраняет общий предел 60 и освобождает оба счётчика через минуту', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await setup(true);
    for (let n = 0; n < 60; n++) {
      const ip = '192.0.2.' + (Math.floor(n / IP_LIMIT) + 1);
      expect((await request(ip)).statusCode).toBe(200);
    }
    expect((await request('192.0.2.100')).statusCode).toBe(429);
    vi.advanceTimersByTime(MINUTE);
    expect((await request(VISITOR)).statusCode).toBe(200);
  });

  it('пропускает занятые такты очистки и останавливает таймер при закрытии', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const first = createDeferred();
    const pending = createDeferred();
    const run = vi
      .spyOn(db, '$transaction')
      .mockImplementationOnce(() => first.promise)
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementationOnce(() => pending.promise);
    const onError = vi.fn();
    const stop = startTrialCleanup(db, onError);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(run).toHaveBeenCalledTimes(1);
    first.release();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(onError).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(run).toHaveBeenCalledTimes(3);
    const closed = vi.fn();
    const closing = stop().then(closed);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(closed).not.toHaveBeenCalled();
    pending.release();
    await closing;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(run).toHaveBeenCalledTimes(3);
  });
});
