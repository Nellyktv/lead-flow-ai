import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { getMigrationPath, getMigrationUrl } from '../prisma/migration-path.js';

const readInit = (path: string) =>
  readFileSync(join(path, 'init', 'migration.sql'), 'utf8');

it('облачный deploy пропускает только создание public и не меняет локальные миграции', () => {
  const source = getMigrationPath(undefined);
  const original = readInit(source);
  const isolated = getMigrationPath(
    'postgresql://lead_flow_app@localhost/postgres?schema=lead_flow',
  );
  expect(isolated).not.toBe(source);
  expect(readInit(isolated)).toBe(
    original.replace('CREATE SCHEMA IF NOT EXISTS "public";', ''),
  );
  expect(readInit(source)).toBe(original);
  expect(getMigrationPath('postgresql://test@localhost/test')).toBe(source);
});

it('не готовит миграции для соседней схемы', () => {
  expect(() =>
    getMigrationPath(
      'postgresql://lead_flow_app@localhost/postgres?schema=opsdesk',
    ),
  ).toThrow();
});

it('переводит проверку TLS для движка Prisma CLI без изменения настроек pg', () => {
  const url =
    'postgresql://lead_flow_app@db.example.supabase.co/postgres?schema=lead_flow&sslmode=verify-full';
  const cli = new URL(getMigrationUrl(url)!);
  expect(cli.searchParams.get('sslmode')).toBe('require');
  expect(cli.searchParams.get('sslaccept')).toBe('strict');
  expect(cli.searchParams.get('sslcert')).toMatch(/prod-ca-2021\.crt$/u);
  expect(cli.searchParams.get('schema')).toBe('lead_flow');
  expect(getMigrationUrl(undefined)).toBeUndefined();
  expect(getMigrationUrl('postgresql://test@localhost/test')).toBe(
    'postgresql://test@localhost/test',
  );
});
