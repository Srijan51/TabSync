import 'server-only';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../env';
import * as schema from './schema';

export type TabSyncDatabase = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __tabsyncPgClient?: ReturnType<typeof postgres>;
  __tabsyncDrizzleDb?: TabSyncDatabase;
};

function createPgClient() {
  return postgres(env.DATABASE_URL, {
    prepare: false, // Required for Neon / Supabase transaction-mode pooling
    max: env.NODE_ENV === 'production' ? 5 : 10,
    idle_timeout: 20,
    connect_timeout: 15,
  });
}

export function getDb(): TabSyncDatabase {
  if (!globalForDb.__tabsyncPgClient) {
    globalForDb.__tabsyncPgClient = createPgClient();
  }
  if (!globalForDb.__tabsyncDrizzleDb) {
    globalForDb.__tabsyncDrizzleDb = drizzle(globalForDb.__tabsyncPgClient, {
      schema,
    });
  }
  return globalForDb.__tabsyncDrizzleDb;
}

/**
 * Lazy-initialized Drizzle DB proxy so importing schema/types does not force an
 * eager TCP connection before a query is executed.
 */
export const db: TabSyncDatabase = new Proxy({} as TabSyncDatabase, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export async function closeDb(): Promise<void> {
  if (globalForDb.__tabsyncPgClient) {
    await globalForDb.__tabsyncPgClient.end({ timeout: 5 });
    globalForDb.__tabsyncPgClient = undefined;
    globalForDb.__tabsyncDrizzleDb = undefined;
  }
}

export * from './schema';
