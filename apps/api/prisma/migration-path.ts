import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabaseSchema, getDatabaseUrl } from '../src/db-schema.js';

const INITIAL_SCHEMA = 'CREATE SCHEMA IF NOT EXISTS "public";';

export const getMigrationPath = (url: string | undefined) => {
  const source = fileURLToPath(new URL('./migrations/', import.meta.url));
  if (url === undefined || getDatabaseSchema(url) === 'public') return source;

  if (process.argv.includes('migrate') && process.argv.includes('dev'))
    throw new Error('Use a local database for migrate dev');

  // Первая локальная миграция создаёт public. В облаке схема уже подготовлена
  // администратором, а роль приложения не может создавать схемы в базе.
  const path = mkdtempSync(join(tmpdir(), 'lead-flow-migrations-'));
  process.once('exit', () => rmSync(path, { recursive: true, force: true }));
  cpSync(source, path, { recursive: true });
  const init = join(path, 'init', 'migration.sql');
  const sql = readFileSync(init, 'utf8');
  if (sql.split(INITIAL_SCHEMA).length !== 2)
    throw new Error('Unexpected initial Lead Flow migration');
  writeFileSync(init, sql.replace(INITIAL_SCHEMA, ''));
  return path;
};

// Драйвер pg и движок миграций используют разные имена для строгого TLS.
export const getMigrationUrl = (connectionString: string | undefined) => {
  if (connectionString === undefined) return undefined;
  const url = getDatabaseUrl(connectionString);
  if (url.searchParams.get('sslmode') !== 'verify-full')
    return connectionString;
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslaccept', 'strict');
  const ca = url.searchParams.get('sslrootcert');
  if (ca) {
    url.searchParams.delete('sslrootcert');
    url.searchParams.set('sslcert', ca);
  }
  return url.href;
};
