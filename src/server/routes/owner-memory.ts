import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { checkMemoryHealth } from '@/memory/client';
import { getCustomerContext } from '@/memory/operations';
import { assertSpaceBelongsToCustomer } from '@/memory/spaces';
import {
  replayMemorySyncQueue,
  syncOrEnqueueCorrect,
  syncOrEnqueueForget,
} from '@/memory/sync-queue';
import { requireOwnerSession } from '../auth/owner-session';
import {
  correctMemoryRequestSchema,
  forgetConfirmSchema,
  type CustomerMemoryEntryDto,
  type MemoryInspectorResponse,
  type RetrySyncResponse,
} from '../contracts';
import { customers, db, memorySyncQueue } from '../db';
import { clearCustomerClarificationState } from '../orders/clarification-store';
import {
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  ValidationError,
  withApiHandler,
} from '../errors';

const uuidSchema = z.string().uuid('Invalid customer ID format.');

function parseCustomerId(rawId: string | undefined): string {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new ValidationError('Invalid customer ID format.');
  }
  return parsed.data;
}

export const handleGetOwnerMemory = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const customerIdParam = req.nextUrl.searchParams.get('customerId')?.trim();

    let customerRows: Array<typeof customers.$inferSelect>;
    if (customerIdParam) {
      const customerId = parseCustomerId(customerIdParam);
      customerRows = await db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.id, customerId),
            eq(customers.shopId, session.shopId),
          ),
        )
        .limit(1);
      if (customerRows.length === 0) {
        throw new NotFoundError('Customer not found.');
      }
    } else {
      customerRows = await db
        .select()
        .from(customers)
        .where(eq(customers.shopId, session.shopId))
        .orderBy(asc(customers.name));
    }

    const [pendingRows, health] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(memorySyncQueue)
        .where(
          and(
            eq(memorySyncQueue.shopId, session.shopId),
            inArray(memorySyncQueue.status, ['pending', 'failed']),
          ),
        ),
      checkMemoryHealth(),
    ]);

    const memoryOnline = health === 'online';
    const pendingSyncCount = pendingRows[0]?.count ?? 0;
    const nowMs = Date.now();

    const entries: CustomerMemoryEntryDto[] = await Promise.all(
      customerRows.map(async (customer) => {
        assertSpaceBelongsToCustomer(
          customer.geniffySpaceId,
          session.shopId,
          customer.id,
        );

        const timerActive =
          customer.memoryLearningUntil !== null &&
          customer.memoryLearningUntil.getTime() > nowMs;

        if (!memoryOnline) {
          return {
            customerId: customer.id,
            customerName: customer.name,
            geniffySpaceId: customer.geniffySpaceId,
            contextSummary: customer.quickNote
              ? `(Memory offline — saved note) ${customer.quickNote}`
              : '',
            sources: [],
            learningInProgress: false,
            memoryLearningUntil: customer.memoryLearningUntil
              ? customer.memoryLearningUntil.toISOString()
              : null,
          };
        }

        const ctxRes = await getCustomerContext(customer.geniffySpaceId);
        return {
          customerId: customer.id,
          customerName: customer.name,
          geniffySpaceId: customer.geniffySpaceId,
          contextSummary: ctxRes.ok ? ctxRes.contextSummary : '',
          sources: ctxRes.ok ? ctxRes.sources : [],
          learningInProgress:
            timerActive || (ctxRes.ok && ctxRes.hasLearningInProgress),
          memoryLearningUntil: customer.memoryLearningUntil
            ? customer.memoryLearningUntil.toISOString()
            : null,
        };
      }),
    );

    const payload: MemoryInspectorResponse = {
      ok: true,
      memoryOnline,
      pendingSyncCount,
      entries,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);

export const handleCorrectOwnerMemory = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawId } = await ctx.params;
  const customerId = parseCustomerId(rawId);
  const input = await parseJsonBody(req, correctMemoryRequestSchema);

  const rows = await db
    .select()
    .from(customers)
    .where(
      and(eq(customers.id, customerId), eq(customers.shopId, session.shopId)),
    )
    .limit(1);

  const customer = rows[0];
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }

  const syncRes = await syncOrEnqueueCorrect({
    shopId: session.shopId,
    customerId: customer.id,
    spaceId: customer.geniffySpaceId,
    input: {
      title: `Owner correction for ${customer.name}`,
      matchQuery: customer.name,
      text: `OWNER CORRECTION for ${customer.name}: ${input.correctionText}`,
    },
    markLearning: true,
  });

  return jsonWithRequestId(
    {
      ok: true,
      customerId: customer.id,
      memorySyncStatus: syncRes.memorySyncStatus,
      memoryLearningUntil: syncRes.memoryLearningUntil
        ? syncRes.memoryLearningUntil.toISOString()
        : null,
      requestId,
    },
    requestId,
    200,
  );
});

export const handleForgetOwnerMemory = withApiHandler<{ customerId: string }>(
  async (req, ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const { customerId: rawId } = await ctx.params;
    const customerId = parseCustomerId(rawId);
    await parseJsonBody(req, forgetConfirmSchema);

    const rows = await db
      .select()
      .from(customers)
      .where(
        and(eq(customers.id, customerId), eq(customers.shopId, session.shopId)),
      )
      .limit(1);

    const customer = rows[0];
    if (!customer) {
      throw new NotFoundError('Customer not found.');
    }

    const syncRes = await syncOrEnqueueForget({
      shopId: session.shopId,
      customerId: customer.id,
      spaceId: customer.geniffySpaceId,
    });

    clearCustomerClarificationState(session.shopId, customer.id);

    await db
      .update(customers)
      .set({
        quickNote: null,
        memoryLearningUntil: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(customers.id, customer.id),
          eq(customers.shopId, session.shopId),
        ),
      );

    return jsonWithRequestId(
      {
        ok: true,
        customerId: customer.id,
        forgotten: true,
        memorySyncStatus: syncRes.memorySyncStatus,
        requestId,
      },
      requestId,
      200,
    );
  },
);

export const handleRetryMemorySync = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const result = await replayMemorySyncQueue(session.shopId);

    const payload: RetrySyncResponse = {
      ok: true,
      syncedCount: result.syncedCount,
      remainingCount: result.remainingCount,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);
