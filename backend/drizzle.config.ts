import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();
const sqlHost = process.env['SQL_HOST'] || 'localhost';
const sqlDbName = process.env['SQL_DB_NAME'];
const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'];
const sqlPort = process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : undefined;

if (!sqlHost) throw new Error('SQL_HOST must be set in environment variables.');
if (!databaseUrl && !sqlDbName) throw new Error('Set DATABASE_URL or SQL_DB_NAME in environment variables.');
if (!databaseUrl && !user) throw new Error('Set DATABASE_URL or SQL_ADMIN_USER/SQL_USER in environment variables.');
if (!databaseUrl && !password) throw new Error('Set DATABASE_URL or SQL_ADMIN_PASSWORD/SQL_PASSWORD in environment variables.');

export default defineConfig({
  schema: './db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: databaseUrl
    ? { url: databaseUrl, ssl: { rejectUnauthorized: false } }
    : {
        host: sqlHost,
        ...(sqlPort && Number.isFinite(sqlPort) ? { port: sqlPort } : {}),
        user,
        password,
        database: sqlDbName as string,
        ssl: false,
      },
  verbose: true,
});
