import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { getDatabaseUrl } from './db-schema.js';

const inviteTables = new WeakMap<PrismaClient, Prisma.Sql>();

export const createDb = (connectionString: string) => {
  const url = getDatabaseUrl(connectionString);
  const schema = url.searchParams.get('schema') ?? 'public';
  const adapter = new PrismaPg({ connectionString: url.href }, { schema });
  const client = new PrismaClient({ adapter });
  // Сырые запросы не учитывают схему адаптера Prisma.
  inviteTables.set(
    client,
    schema === 'lead_flow'
      ? Prisma.sql`"lead_flow"."Invite"`
      : Prisma.sql`"public"."Invite"`,
  );
  return client;
};

export const getInviteTable = (client: PrismaClient) => {
  const table = inviteTables.get(client);
  if (!table) throw new Error('Unknown Lead Flow database client');
  return table;
};

let db: PrismaClient | undefined;

export const getDb = () => {
  if (db) return db;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  db = createDb(url);
  return db;
};
