import { Prisma } from '@prisma/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getDb } from '../src/db.js';
import { seedDemoLeads } from './seed-demo-leads.js';

const { disconnect } = vi.hoisted(() => ({
  disconnect: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../src/db.js', () => ({
  getDb: vi.fn(() => ({ $disconnect: disconnect })),
}));
vi.mock('./seed-demo-leads.js', () => ({
  seedDemoLeads: vi.fn().mockResolvedValue(undefined),
}));

const originalExitCode = process.exitCode;
const PRIVATE_ERROR_TEXT = 'test text from a database record';

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  process.exitCode = undefined;
});

it.each([
  {
    error: new Prisma.PrismaClientKnownRequestError(PRIVATE_ERROR_TEXT, {
      code: 'P2002',
      clientVersion: 'test',
      meta: { value: PRIVATE_ERROR_TEXT },
    }),
    diagnostic: 'PrismaClientKnownRequestError (P2002)',
  },
  {
    error: Object.assign(new Error(PRIVATE_ERROR_TEXT), {
      name: PRIVATE_ERROR_TEXT,
      code: 'P2002',
    }),
    diagnostic: 'Error',
  },
])(
  'при сбое пишет безопасную диагностику $diagnostic',
  async ({ error, diagnostic }) => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.mocked(seedDemoLeads).mockRejectedValueOnce(error);

    await import('./seed.js');

    expect(process.exitCode).toBe(1);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(diagnostic),
    );
    expect(console.error).not.toHaveBeenCalledWith(
      expect.stringContaining(PRIVATE_ERROR_TEXT),
    );
  },
);

afterEach(() => {
  process.exitCode = originalExitCode;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each([undefined, '0', 'true'])(
  'отказывает в запуске production без SEED_DEMO=1 (%s)',
  async (flag) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SEED_DEMO', flag);

    await import('./seed.js');

    expect(process.exitCode).toBe(1);
    expect(getDb).not.toHaveBeenCalled();
    expect(seedDemoLeads).not.toHaveBeenCalled();
  },
);

it.each([
  { environment: 'production', flag: '1' },
  { environment: 'development', flag: undefined },
])(
  'запускает разрешённый сид ($environment)',
  async ({ environment, flag }) => {
    vi.stubEnv('NODE_ENV', environment);
    vi.stubEnv('SEED_DEMO', flag);

    await import('./seed.js');

    expect(process.exitCode).toBeUndefined();
    expect(getDb).toHaveBeenCalledOnce();
    expect(seedDemoLeads).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
  },
);
