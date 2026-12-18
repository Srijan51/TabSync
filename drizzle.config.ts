import fs from 'node:fs';
import { defineConfig } from 'drizzle-kit';

if (fs.existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}
if (fs.existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url:
      process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0
        ? process.env.DATABASE_URL
        : 'postgresql://placeholder:placeholder@localhost:5432/tabsync',
  },
  strict: true,
  verbose: true,
});
