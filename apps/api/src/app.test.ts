import { expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import * as database from './db.js';

it('создаёт Fastify без прикладных маршрутов', async () => {
  const app = createApp();
  try {
    await app.ready();
    expect((await app.inject({ method: 'GET', url: '/' })).statusCode).toBe(
      404,
    );
  } finally {
    await app.close();
  }
});

const LOCAL_PROXY_ADDRESS = '127.0.0.1';
const REMOTE_ADDRESS = '192.0.2.10';
const FORWARDED_ADDRESS = '192.0.2.20';

it.each([
  ['нулевая глубина', 0, LOCAL_PROXY_ADDRESS, undefined, LOCAL_PROXY_ADDRESS],
  ['локальный прокси', 1, LOCAL_PROXY_ADDRESS, undefined, FORWARDED_ADDRESS],
  ['прямой запрос', 1, REMOTE_ADDRESS, undefined, REMOTE_ADDRESS],
  ['явный прокси', 1, REMOTE_ADDRESS, REMOTE_ADDRESS, FORWARDED_ADDRESS],
] as const)(
  'определяет IP по настройкам прокси (%s)',
  async (_name, hops, remoteAddress, trustProxyIp, expectedIp) => {
    const app = createApp({ trustProxy: hops, trustProxyIp });
    app.get('/test-ip', (request) => ({ ip: request.ip }));
    try {
      const response = await app.inject({
        url: '/test-ip',
        remoteAddress,
        headers: { 'x-forwarded-for': `192.0.2.30, ${FORWARDED_ADDRESS}` },
      });

      expect(response.json()).toEqual({ ip: expectedIp });
    } finally {
      await app.close();
    }
  },
);

it('отключает Prisma при закрытии приложения', async () => {
  vi.stubEnv('BOT_SERVICE_TOKEN', 'test-service-token');
  const db = database.createDb('postgresql://test:test@localhost:5432/test');
  const disconnect = vi.spyOn(db, '$disconnect');
  const getDb = vi.spyOn(database, 'getDb').mockReturnValue(db);
  try {
    const app = createApp();
    await app.ready();
    await app.close();

    expect(getDb).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
  } finally {
    disconnect.mockRestore();
    await db.$disconnect();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});
