import { fileURLToPath } from 'node:url';

const APP_ROLE = 'lead_flow_app';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'postgres']);
const PARAMETERS = new Set([
  'schema',
  'host',
  'sslmode',
  'connect_timeout',
  'connection_limit',
  'pool_timeout',
]);
const invalidConnection = () =>
  new Error('Invalid Lead Flow database configuration');

export const getDatabaseSchema = (connectionString: string) => {
  const url = URL.parse(connectionString);
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname
  )
    throw invalidConnection();

  const { searchParams, username, hostname } = url;
  const local = LOCAL_HOSTS.has(hostname);
  for (const key of searchParams.keys()) {
    if (!PARAMETERS.has(key) || searchParams.getAll(key).length !== 1)
      throw invalidConnection();
  }
  const socket = searchParams.get('host');
  if (socket !== null && (!local || !socket.startsWith('/')))
    throw invalidConnection();

  const schema = searchParams.get('schema') ?? 'public';
  if (
    schema === 'public' &&
    local &&
    username !== APP_ROLE &&
    username !== 'opsdesk_app'
  )
    return schema;

  const pooled = hostname.endsWith('.pooler.supabase.com');
  const validRole = pooled
    ? /^lead_flow_app\.[a-z0-9-]+$/u.test(username)
    : username === APP_ROLE;
  if (
    schema !== 'lead_flow' ||
    !validRole ||
    (!local && searchParams.get('sslmode') !== 'verify-full')
  )
    throw invalidConnection();
  return schema;
};

// Доверяем этому центру сертификации только для базы Supabase.
export const getDatabaseUrl = (connectionString: string) => {
  getDatabaseSchema(connectionString);
  const url = new URL(connectionString);
  if (
    url.hostname.endsWith('.pooler.supabase.com') ||
    (url.hostname.startsWith('db.') && url.hostname.endsWith('.supabase.co'))
  ) {
    const ca = new URL('../../../supabase/prod-ca-2021.crt', import.meta.url);
    url.searchParams.set('sslrootcert', fileURLToPath(ca));
  }
  return url;
};
