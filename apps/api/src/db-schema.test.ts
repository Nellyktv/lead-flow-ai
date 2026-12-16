import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { getDatabaseSchema, getDatabaseUrl } from './db-schema.js';

const LOCAL_URL = 'postgresql://test:test@localhost:5432/lead_flow_test';
const CLOUD_URL =
  'postgresql://lead_flow_app:synthetic-password@db.example-ref.supabase.co:5432/postgres';
const POOLER_URL =
  'postgresql://lead_flow_app.example-ref:synthetic-password@aws-0-example.pooler.supabase.com:6543/postgres';
const REJECTED_ROLE_URL = CLOUD_URL.replace('lead_flow_app', 'synthetic-role');
const VERIFY_TLS = 'sslmode=verify-full';
const CLOUD_QUERY = `schema=lead_flow&${VERIFY_TLS}`;
const SOCKET = '%2Ftmp%2Flead-flow-test';

describe('схема подключения к PostgreSQL', () => {
  it.each([CLOUD_URL, POOLER_URL])(
    'проверяет Supabase по корневому сертификату для %s',
    (base) => {
      const url = getDatabaseUrl(`${base}?${CLOUD_QUERY}`);
      const path = url.searchParams.get('sslrootcert');
      expect(url.searchParams.get('sslmode')).toBe('verify-full');
      expect(path).toBeTruthy();
      const ca = new X509Certificate(readFileSync(path!));
      expect(ca.ca).toBe(true);
      expect(ca.subject).toContain('CN=Supabase Root 2021 CA');
    },
  );

  it('не добавляет сертификат локально и запрещает подмену через URL', () => {
    expect(getDatabaseUrl(LOCAL_URL).href).toBe(LOCAL_URL);
    expect(() =>
      getDatabaseUrl(`${POOLER_URL}?${CLOUD_QUERY}&sslrootcert=/tmp/other`),
    ).toThrow();
  });

  it.each(['localhost', '127.0.0.1', 'postgres'])(
    'использует public на %s с явной схемой и без неё',
    (host) => {
      const connectionString = LOCAL_URL.replace('localhost', host);

      expect(getDatabaseSchema(connectionString)).toBe('public');
      expect(getDatabaseSchema(`${connectionString}?schema=public`)).toBe(
        'public',
      );
    },
  );

  it.each([
    ['прямое подключение', CLOUD_URL],
    ['подключение через пулер', POOLER_URL],
  ])('использует lead_flow для роли приложения (%s)', (_kind, url) => {
    expect(getDatabaseSchema(`${url}?${CLOUD_QUERY}`)).toBe('lead_flow');
  });

  it('использует lead_flow с локальным Unix-сокетом', () => {
    const url = LOCAL_URL.replace('test:test', 'lead_flow_app:test');

    expect(getDatabaseSchema(`${url}?schema=lead_flow&host=${SOCKET}`)).toBe(
      'lead_flow',
    );
  });

  it.each([
    ['облачное подключение без схемы', `${CLOUD_URL}?${VERIFY_TLS}`],
    [
      'облачное подключение со схемой public',
      `${CLOUD_URL}?schema=public&${VERIFY_TLS}`,
    ],
    ['пустая схема', `${LOCAL_URL}?schema=`],
    ['чужая схема', `${CLOUD_URL}?schema=opsdesk&${VERIFY_TLS}`],
    ['неизвестная схема', `${LOCAL_URL}?schema=unexpected`],
    ['разные схемы', `${CLOUD_URL}?${CLOUD_QUERY}&schema=public`],
    ['повтор той же схемы', `${CLOUD_URL}?${CLOUD_QUERY}&%73chema=lead_flow`],
    [
      'чужая роль',
      `${CLOUD_URL.replace('lead_flow_app', 'postgres')}?${CLOUD_QUERY}`,
    ],
    [
      'чужая роль в пулере',
      `${POOLER_URL.replace('lead_flow_app', 'postgres')}?${CLOUD_QUERY}`,
    ],
    [
      'роль пулера на постороннем хосте',
      `${POOLER_URL.replace('.pooler.supabase.com', '.pooler.supabase.com.invalid')}?${CLOUD_QUERY}`,
    ],
    [
      'параметр options',
      `${CLOUD_URL}?${CLOUD_QUERY}&options=-c%20search_path%3Dopsdesk`,
    ],
    ['параметр user', `${CLOUD_URL}?${CLOUD_QUERY}&user=postgres`],
    [
      'повтор host с удалённым адресом после локального сокета',
      `${LOCAL_URL}?host=${SOCKET}&host=database.invalid`,
    ],
    ['повтор одного сокета', `${LOCAL_URL}?host=${SOCKET}&host=${SOCKET}`],
    ['параметр hostaddr', `${CLOUD_URL}?${CLOUD_QUERY}&hostaddr=192.0.2.1`],
    ['параметр ssl', `${CLOUD_URL}?${CLOUD_QUERY}&ssl=false`],
    ['повтор sslmode', `${CLOUD_URL}?${CLOUD_QUERY}&${VERIFY_TLS}`],
    ['пустой URL', ''],
    ['неверный протокол', LOCAL_URL.replace('postgresql:', 'https:')],
    ['неверный порт', LOCAL_URL.replace(':5432', ':not-a-port')],
  ])('отклоняет подключение: %s', (_kind, url) => {
    expect(() => getDatabaseSchema(url)).toThrow(Error);
  });

  it.each([
    ['отсутствует', ''],
    ['отключён', '&sslmode=disable'],
    ['по возможности', '&sslmode=prefer'],
    ['без проверки имени сервера', '&sslmode=verify-ca'],
    ['только обязательный TLS', '&sslmode=require'],
    ['переопределён', '&sslmode=verify-full&sslmode=disable'],
  ])('отклоняет удалённое подключение, если TLS %s', (_kind, tls) => {
    expect(() =>
      getDatabaseSchema(`${CLOUD_URL}?schema=lead_flow${tls}`),
    ).toThrow(Error);
  });

  it.each([
    ['неверная схема', `${REJECTED_ROLE_URL}?schema=opsdesk&${VERIFY_TLS}`],
    ['неверный URL', REJECTED_ROLE_URL.replace(':5432', ':not-a-port')],
  ])('скрывает строку подключения и пароль в ошибке: %s', (_kind, url) => {
    let reportedError: unknown;
    try {
      getDatabaseSchema(url);
    } catch (error) {
      reportedError = error;
    }

    expect(reportedError).toBeInstanceOf(Error);
    const diagnostics = inspect(reportedError, { depth: null });
    expect(diagnostics).not.toContain(url);
    expect(diagnostics).not.toContain('synthetic-password');
    expect(diagnostics).not.toContain('synthetic-role');
  });
});
