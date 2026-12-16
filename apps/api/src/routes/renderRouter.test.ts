import { EventEmitter, once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import Fastify from 'fastify';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { renderRouter } from './renderRouter.js';

const INDEX_HTML = '<!doctype html><title>Lead Flow test fixture</title>';
const ASSET = 'console.log("fixture");';
const PRIVATE_FILE = 'synthetic-private-file';
const WEBHOOK_SECRET = 'synthetic-webhook-secret';
const SECRET_HEADER = 'x-telegram-bot-api-secret-token';
const UPDATE = {
  update_id: 1,
  message: { text: 'synthetic-update-text' },
};

describe('маршруты Render', () => {
  const handleUpdate = vi.fn<(body: unknown) => Promise<void>>();
  let logs = '';
  const app = Fastify({
    logger: {
      stream: new Writable({
        write(chunk, _encoding, done) {
          logs += String(chunk);
          done();
        },
      }),
    },
  });
  let fixture: string;

  beforeAll(async () => {
    fixture = await mkdtemp(join(tmpdir(), 'lead-flow-render-test-'));
    const dist = join(fixture, 'dist');
    await mkdir(join(dist, 'assets'), { recursive: true });
    await Promise.all([
      writeFile(join(dist, 'index.html'), INDEX_HTML),
      writeFile(join(dist, 'assets', 'foo.js'), ASSET),
      writeFile(join(dist, 'private.txt'), PRIVATE_FILE),
      writeFile(join(fixture, 'outside.txt'), PRIVATE_FILE),
    ]);
    await app.register(renderRouter, {
      dist,
      webhookSecret: WEBHOOK_SECRET,
      handleUpdate,
    });
  });

  beforeEach(() => {
    logs = '';
    handleUpdate.mockReset().mockResolvedValue(undefined);
  });

  afterAll(async () => {
    await app.close();
    if (fixture) await rm(fixture, { recursive: true, force: true });
  });

  const postUpdate = (
    payload: Record<string, unknown>,
    secret: string | undefined = WEBHOOK_SECRET,
  ) =>
    app.inject({
      method: 'POST',
      url: '/telegram',
      headers: secret ? { [SECRET_HEADER]: secret } : {},
      payload,
    });

  it('показывает готовность сервера', async () => {
    const response = await app.inject('/healthz');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });

  it.each(['/', '/login', '/leads', '/leads/abc', '/stats'])(
    'отдаёт HTML панели по маршруту %s',
    async (url) => {
      const response = await app.inject(url);

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toMatch(/^text\/html\b/u);
      expect(response.body).toBe(INDEX_HTML);
    },
  );

  it('отдаёт JavaScript из каталога assets', async () => {
    const response = await app.inject('/assets/foo.js');

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/javascript/u);
    expect(response.body).toBe(ASSET);
  });

  it.each([
    '/unknown',
    '/api/unknown',
    '/assets/missing.js',
    '/private.txt',
    '/outside.txt',
  ])('возвращает 404 для %s', async (url) => {
    const response = await app.inject(url);

    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain(PRIVATE_FILE);
    expect(response.body).not.toBe(INDEX_HTML);
  });

  it('передаёт полученное обновление обработчику при верном секрете', async () => {
    const response = await postUpdate(UPDATE);

    expect(response.statusCode).toBeGreaterThanOrEqual(200);
    expect(response.statusCode).toBeLessThan(300);
    expect(handleUpdate).toHaveBeenCalledExactlyOnceWith(UPDATE);
  });

  it.each([
    ['без заголовка', ''],
    ['с неверным секретом', 'another-synthetic-secret'],
  ])('отклоняет запрос Telegram %s', async (_kind, secret) => {
    const response = await postUpdate(UPDATE, secret);

    expect(response.statusCode).toBe(403);
    expect(handleUpdate).not.toHaveBeenCalled();
  });

  it('отклоняет два заголовка с секретом Telegram', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/telegram',
      headers: { [SECRET_HEADER]: [WEBHOOK_SECRET, WEBHOOK_SECRET] },
      payload: UPDATE,
    });

    expect(response.statusCode).toBe(403);
    expect(handleUpdate).not.toHaveBeenCalled();
  });

  it.each([undefined, '1', 1.5, -1])(
    'отклоняет обновление с неверным update_id %s',
    async (update_id) => {
      const response = await postUpdate({ ...UPDATE, update_id });

      expect(response.statusCode).toBe(400);
      expect(handleUpdate).not.toHaveBeenCalled();
    },
  );

  it('возвращает 503 без раскрытия входных данных при ошибке обработчика', async () => {
    handleUpdate.mockRejectedValueOnce(new Error(UPDATE.message.text));

    const response = await postUpdate(UPDATE);

    expect(response.statusCode).toBe(503);
    expect(handleUpdate).toHaveBeenCalledExactlyOnceWith(UPDATE);
    const diagnostics = response.body + logs;
    expect(diagnostics).not.toContain(UPDATE.message.text);
    expect(diagnostics).not.toContain(WEBHOOK_SECRET);
  });

  it('обрабатывает следующее обновление после сбоя первого', async () => {
    const firstUpdate = new EventEmitter();
    const firstStarted = once(firstUpdate, 'started');
    handleUpdate.mockImplementationOnce(() => {
      const firstHandling = once(firstUpdate, 'failed').then(() => {
        throw new Error('synthetic-handler-failure');
      });
      firstUpdate.emit('started');
      return firstHandling;
    });
    const nextUpdate = { ...UPDATE, update_id: UPDATE.update_id + 1 };
    const first = postUpdate(UPDATE);
    await firstStarted;

    const second = postUpdate(nextUpdate);
    await setImmediate();
    const callsBeforeFailure = handleUpdate.mock.calls.length;
    firstUpdate.emit('failed');
    const [firstResponse, secondResponse] = await Promise.all([first, second]);

    expect(callsBeforeFailure).toBe(1);
    expect(firstResponse.statusCode).toBe(503);
    expect(secondResponse.statusCode).toBe(200);
    expect(handleUpdate.mock.calls).toEqual([[UPDATE], [nextUpdate]]);
  });
});
