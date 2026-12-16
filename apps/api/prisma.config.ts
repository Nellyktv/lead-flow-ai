import { defineConfig } from 'prisma/config';
import { getMigrationPath, getMigrationUrl } from './prisma/migration-path.js';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: getMigrationPath(process.env.DATABASE_URL) },
  datasource: { url: getMigrationUrl(process.env.DATABASE_URL) },
});
