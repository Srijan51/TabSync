import { forgetCustomerSpace } from '@/memory/operations';
import { closeDb, db, getDb } from '@/server/db';
import { customers } from '@/server/db/schema';
import { sql } from 'drizzle-orm';

async function main(): Promise<void> {
  console.log('Resetting TabSync database and Geniffy test spaces...');
  getDb();

  const existingCustomers = await db
    .select({
      id: customers.id,
      name: customers.name,
      geniffySpaceId: customers.geniffySpaceId,
    })
    .from(customers);

  for (const cust of existingCustomers) {
    const res = await forgetCustomerSpace(cust.geniffySpaceId);
    if (res.ok) {
      console.log(`  Forgot Geniffy space for ${cust.name} (${cust.geniffySpaceId})`);
    } else {
      console.warn(
        `  Skipped Geniffy space ${cust.geniffySpaceId}: ${res.errorMessage ?? 'unavailable'}`,
      );
    }
  }

  await db.execute(
    sql`TRUNCATE TABLE credit_overrides, memory_sync_queue, ledger_entries, payment_promises, payments, order_revisions, order_items, orders, catalog_items, customers, owner_sessions, shops CASCADE`,
  );

  console.log('Database tables truncated cleanly.');
}

main()
  .catch((err) => {
    console.error('Reset failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
