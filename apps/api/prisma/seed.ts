import { Prisma } from '@prisma/client';
import { loadStudioConfig } from '../src/business-config.js';
import { getDb } from '../src/db.js';
import ru from '../src/i18n/ru.json' with { type: 'json' };
import { buildDemoLeads } from './demo-data.js';
import { seedDemoLeads } from './seed-demo-leads.js';

const SAFE_ERROR_NAMES = new Set([
  'Error',
  'SyntaxError',
  'TypeError',
  'ZodError',
  'PrismaClientInitializationError',
  'PrismaClientKnownRequestError',
  'PrismaClientUnknownRequestError',
  'PrismaClientRustPanicError',
  'PrismaClientValidationError',
]);

const getSeedError = (error: unknown) => {
  if (!(error instanceof Error) || !SAFE_ERROR_NAMES.has(error.name))
    return 'Error';

  const code =
    error instanceof Prisma.PrismaClientKnownRequestError
      ? error.code
      : error instanceof Prisma.PrismaClientInitializationError
        ? error.errorCode
        : undefined;
  return code && /^P\d{4}$/u.test(code)
    ? `${error.name} (${code})`
    : error.name;
};

const runSeed = async () => {
  const leads = buildDemoLeads(loadStudioConfig());
  const db = getDb();
  try {
    await seedDemoLeads(db, leads);
  } finally {
    await db.$disconnect();
  }
  console.info(`${ru.seedDemo.created} (${leads.length})`);
};

if (process.env.NODE_ENV === 'production' && process.env.SEED_DEMO !== '1') {
  console.error(ru.seedDemo.productionOptIn);
  process.exitCode = 1;
} else {
  try {
    await runSeed();
  } catch (error) {
    console.error(`${ru.seedDemo.failed} ${getSeedError(error)}`);
    process.exitCode = 1;
  }
}
