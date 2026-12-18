import 'server-only';
import { inArray, sql } from 'drizzle-orm';
import { checkMemoryHealth } from '@/memory/client';
import type { HealthResponse } from '../contracts';
import { db, memorySyncQueue } from '../db';
import { jsonWithRequestId, withApiHandler } from '../errors';

export const handleGetHealth = withApiHandler(async (_req, _ctx, requestId) => {
  let database: 'ok' | 'error' = 'error';
  let pendingMemorySyncCount = 0;

  try {
    await db.execute(sql`SELECT 1`);
    database = 'ok';

    const pendingRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(memorySyncQueue)
      .where(inArray(memorySyncQueue.status, ['pending', 'failed']));

    pendingMemorySyncCount = pendingRows[0]?.count ?? 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database health check failed';
    console.error('[TabSync Health DB Error]', { requestId, message });
  }

  const memoryLayer = await checkMemoryHealth();

  const payload: HealthResponse = {
    ok: database === 'ok',
    testDataOnly: true,
    database,
    memoryLayer,
    pendingMemorySyncCount,
    requestId,
  };

  return jsonWithRequestId(payload, requestId, database === 'ok' ? 200 : 503);
});
