import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { MemorySyncOp, MemorySyncStatus } from '@/server/contracts';
import { customers, db, memorySyncQueue } from '@/server/db';
import {
  addCustomerMemory,
  computeMemoryLearningUntil,
  correctCustomerMemory,
  forgetCustomerSpace,
  type AddMemoryInput,
  type CorrectMemoryInput,
  type MemoryMutationResult,
} from './operations';
import { assertSpaceBelongsToCustomer } from './spaces';

export interface QueuedMemoryPayload {
  spaceId: string;
  text?: string;
  title?: string;
  externalId?: string;
  labels?: Record<string, string>;
  targetMemoryId?: number;
  matchQuery?: string;
}

export async function enqueueMemorySync(params: {
  shopId: string;
  customerId: string;
  operation: MemorySyncOp;
  payload: QueuedMemoryPayload;
  lastError?: string | null;
  lastRequestId?: string | null;
}): Promise<void> {
  await db.insert(memorySyncQueue).values({
    shopId: params.shopId,
    customerId: params.customerId,
    operation: params.operation,
    payload: params.payload as unknown as Record<string, unknown>,
    status: 'pending',
    attempts: 0,
    lastError: params.lastError ?? null,
    lastRequestId: params.lastRequestId ?? null,
  });
}

export async function markCustomerLearningWindow(
  customerId: string,
): Promise<Date> {
  const until = computeMemoryLearningUntil();
  await db
    .update(customers)
    .set({
      memoryLearningUntil: until,
      updatedAt: new Date(),
    })
    .where(eq(customers.id, customerId));
  return until;
}

export async function syncOrEnqueueAdd(params: {
  shopId: string;
  customerId: string;
  spaceId: string;
  input: AddMemoryInput;
  markLearning?: boolean;
}): Promise<{
  memorySyncStatus: MemorySyncStatus;
  memoryLearningUntil: Date | null;
}> {
  assertSpaceBelongsToCustomer(params.spaceId, params.shopId, params.customerId);
  const result = await addCustomerMemory(params.spaceId, params.input);

  if (result.ok) {
    const until =
      params.markLearning !== false
        ? await markCustomerLearningWindow(params.customerId)
        : null;
    return { memorySyncStatus: 'synced', memoryLearningUntil: until };
  }

  await enqueueMemorySync({
    shopId: params.shopId,
    customerId: params.customerId,
    operation: 'add',
    payload: {
      spaceId: params.spaceId,
      text: params.input.text,
      title: params.input.title,
      externalId: params.input.externalId,
      labels: params.input.labels,
    },
    lastError: result.errorMessage,
    lastRequestId: result.requestId,
  });

  return { memorySyncStatus: 'pending', memoryLearningUntil: null };
}

export async function syncOrEnqueueCorrect(params: {
  shopId: string;
  customerId: string;
  spaceId: string;
  input: CorrectMemoryInput;
  markLearning?: boolean;
}): Promise<{
  memorySyncStatus: MemorySyncStatus;
  memoryLearningUntil: Date | null;
}> {
  assertSpaceBelongsToCustomer(params.spaceId, params.shopId, params.customerId);
  const result = await correctCustomerMemory(params.spaceId, params.input);

  if (result.ok) {
    const until =
      params.markLearning !== false
        ? await markCustomerLearningWindow(params.customerId)
        : null;
    return { memorySyncStatus: 'synced', memoryLearningUntil: until };
  }

  await enqueueMemorySync({
    shopId: params.shopId,
    customerId: params.customerId,
    operation: 'correct',
    payload: {
      spaceId: params.spaceId,
      text: params.input.text,
      title: params.input.title,
      externalId: params.input.externalId,
      targetMemoryId: params.input.targetMemoryId,
      matchQuery: params.input.matchQuery,
    },
    lastError: result.errorMessage,
    lastRequestId: result.requestId,
  });

  return { memorySyncStatus: 'pending', memoryLearningUntil: null };
}

export async function syncOrEnqueueForget(params: {
  shopId: string;
  customerId: string;
  spaceId: string;
}): Promise<{ memorySyncStatus: MemorySyncStatus }> {
  assertSpaceBelongsToCustomer(params.spaceId, params.shopId, params.customerId);
  const result = await forgetCustomerSpace(params.spaceId);

  if (result.ok) {
    await db
      .update(customers)
      .set({
        memoryLearningUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, params.customerId));
    return { memorySyncStatus: 'synced' };
  }

  await enqueueMemorySync({
    shopId: params.shopId,
    customerId: params.customerId,
    operation: 'forget',
    payload: {
      spaceId: params.spaceId,
    },
    lastError: result.errorMessage,
    lastRequestId: result.requestId,
  });

  return { memorySyncStatus: 'pending' };
}

export async function replayMemorySyncQueue(
  shopId: string,
): Promise<{ syncedCount: number; remainingCount: number }> {
  const rows = await db
    .select()
    .from(memorySyncQueue)
    .where(
      and(
        eq(memorySyncQueue.shopId, shopId),
        inArray(memorySyncQueue.status, ['pending', 'failed']),
      ),
    )
    .orderBy(asc(memorySyncQueue.createdAt));

  let syncedCount = 0;
  let remainingCount = 0;

  for (const row of rows) {
    const payload = row.payload as unknown as QueuedMemoryPayload;
    const spaceId = payload.spaceId;
    let result: MemoryMutationResult;

    try {
      assertSpaceBelongsToCustomer(spaceId, row.shopId, row.customerId);
      if (row.operation === 'add') {
        result = await addCustomerMemory(spaceId, {
          text: payload.text ?? '',
          title: payload.title,
          externalId: payload.externalId,
          labels: payload.labels,
        });
      } else if (row.operation === 'correct') {
        result = await correctCustomerMemory(spaceId, {
          text: payload.text ?? '',
          title: payload.title,
          externalId: payload.externalId,
          targetMemoryId: payload.targetMemoryId,
          matchQuery: payload.matchQuery,
        });
      } else {
        result = await forgetCustomerSpace(spaceId);
      }
    } catch (err) {
      result = {
        ok: false,
        errorMessage: err instanceof Error ? err.message : 'Replay failed',
        requestId: null,
      };
    }

    if (result.ok) {
      syncedCount += 1;
      await db
        .update(memorySyncQueue)
        .set({
          status: 'synced',
          attempts: row.attempts + 1,
          lastError: null,
          lastRequestId: result.requestId ?? row.lastRequestId,
          syncedAt: new Date(),
        })
        .where(eq(memorySyncQueue.id, row.id));

      if (row.operation !== 'forget') {
        await markCustomerLearningWindow(row.customerId);
      }
    } else {
      remainingCount += 1;
      await db
        .update(memorySyncQueue)
        .set({
          status: 'failed',
          attempts: row.attempts + 1,
          lastError: result.errorMessage ?? 'Geniffy sync failed',
          lastRequestId: result.requestId ?? row.lastRequestId,
        })
        .where(eq(memorySyncQueue.id, row.id));
    }
  }

  return { syncedCount, remainingCount };
}
