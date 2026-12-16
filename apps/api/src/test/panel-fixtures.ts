import { afterEach, beforeEach, vi } from 'vitest';
import { createApp } from '../app.js';
import { createDb } from '../db.js';

export const TEST_PANEL_PASSWORD = 'test-panel-password';
const TEST_SESSION_SECRET = 'test-session-secret-for-inject-only';

export const usePanelFixture = () => {
  let app: ReturnType<typeof createApp>;
  let db: ReturnType<typeof createDb>;

  const createPanel = (ownerPassword: string, sessionSecret: string) =>
    createApp({ panel: { db, ownerPassword, sessionSecret } });

  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('BOT_SERVICE_TOKEN', '');
    vi.stubEnv('N8N_SERVICE_TOKEN', '');
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    app = createPanel(TEST_PANEL_PASSWORD, TEST_SESSION_SECRET);
  });

  afterEach(async () => {
    await app.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const login = (password = TEST_PANEL_PASSWORD) =>
    app.inject({ method: 'POST', url: '/auth/login', payload: { password } });

  const demo = () => app.inject({ method: 'POST', url: '/auth/demo' });

  const restart = async ({
    ownerPassword = TEST_PANEL_PASSWORD,
    sessionSecret = TEST_SESSION_SECRET,
  }: {
    ownerPassword?: string;
    sessionSecret?: string;
  }) => {
    await app.close();
    app = createPanel(ownerPassword, sessionSecret);
  };

  type Response = Awaited<ReturnType<typeof login>>;
  const sessionHeaders = (response: Response) => {
    const cookie = response.cookies[0];
    if (!cookie?.value) throw new Error('Ответ входа не содержит cookie');
    return { cookie: `${cookie.name}=${encodeURIComponent(cookie.value)}` };
  };

  return {
    get app() {
      return app;
    },
    get db() {
      return db;
    },
    demo,
    login,
    restart,
    sessionHeaders,
  };
};
