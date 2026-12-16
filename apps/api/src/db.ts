import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

export const createDb = (connectionString: string) =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

let db: PrismaClient | undefined;

export const getDb = () => {
  if (db) return db;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  db = createDb(url);
  return db;
};
