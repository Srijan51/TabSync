import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { syncOrEnqueueAdd, syncOrEnqueueCorrect } from '@/memory/sync-queue';
import { requireOwnerSession } from '../auth/owner-session';
import {
  createPromiseRequestSchema,
  recordPaymentRequestSchema,
  undoPaymentRequestSchema,
  type PaymentDto,
  type PaymentPromiseDto,
} from '../contracts';
import { customers, db, paymentPromises } from '../db';
import {
  recordPaymentInLedger,
  undoPaymentInLedger,
} from '../db/ledger';
import {
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  ValidationError,
  withApiHandler,
} from '../errors';

const uuidSchema = z.string().uuid('Invalid identifier format.');

function parseUuidParam(rawId: string | undefined, label: string): string {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new ValidationError(`Invalid ${label} format.`);
  }
  return parsed.data;
}

function formatBalanceNote(balancePaise: number): string {
  if (balancePaise > 0) {
    return `Remaining due: ₹${(balancePaise / 100).toFixed(2)}.`;
  }
  if (balancePaise < 0) {
    return `Advance credit held: ₹${(Math.abs(balancePaise) / 100).toFixed(2)}.`;
  }
  return 'Balance is now settled (₹0.00).';
}

export const handleRecordCustomerPayment = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawCustomerId } = await ctx.params;
  const customerId = parseUuidParam(rawCustomerId, 'customer ID');
  const input = await parseJsonBody(req, recordPaymentRequestSchema);

  const idempotencyHeader = req.headers.get('idempotency-key')?.trim();
  if (idempotencyHeader && idempotencyHeader.length > 128) {
    throw new ValidationError('Idempotency-Key exceeds 128 characters.');
  }

  const ledgerResult = await recordPaymentInLedger({
    shopId: session.shopId,
    customerId,
    amountPaise: input.amountPaise,
    method: input.method,
    orderId: input.orderId,
    note: input.note,
    idempotencyKey: idempotencyHeader || undefined,
  });

  const paymentDto: PaymentDto = {
    id: ledgerResult.payment.id,
    orderId: ledgerResult.payment.orderId,
    amountPaise: ledgerResult.payment.amountPaise,
    method: ledgerResult.payment.method,
    note: ledgerResult.payment.note,
    isUndone: ledgerResult.payment.isUndone,
    undoneReason: ledgerResult.payment.undoneReason,
    undoneAt: ledgerResult.payment.undoneAt
      ? ledgerResult.payment.undoneAt.toISOString()
      : null,
    recordedAt: ledgerResult.payment.recordedAt.toISOString(),
  };

  if (ledgerResult.replayed) {
    return jsonWithRequestId(
      {
        ok: true,
        payment: paymentDto,
        newBalancePaise: ledgerResult.newBalancePaise,
        memorySyncStatus: 'synced' as const,
        memoryLearningUntil: null,
        requestId,
      },
      requestId,
      200,
    );
  }

  const customerRows = await db
    .select({
      name: customers.name,
      geniffySpaceId: customers.geniffySpaceId,
    })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);

  const customer = customerRows[0];
  let memorySyncStatus: 'pending' | 'synced' | 'failed' = 'synced';
  let memoryLearningUntil: string | null = null;

  if (customer) {
    const syncRes = await syncOrEnqueueCorrect({
      shopId: session.shopId,
      customerId,
      spaceId: customer.geniffySpaceId,
      input: {
        title: `Payment from ${customer.name}`,
        externalId: `payment-${ledgerResult.payment.id}`,
        matchQuery: 'balance due payment',
        text: `Payment update: ${customer.name} paid ₹${(ledgerResult.payment.amountPaise / 100).toFixed(2)} via ${ledgerResult.payment.method.toUpperCase()} on ${new Date().toISOString().slice(0, 10)}. ${formatBalanceNote(ledgerResult.newBalancePaise)}`,
      },
      markLearning: true,
    });
    memorySyncStatus = syncRes.memorySyncStatus;
    memoryLearningUntil = syncRes.memoryLearningUntil
      ? syncRes.memoryLearningUntil.toISOString()
      : null;
  }

  return jsonWithRequestId(
    {
      ok: true,
      payment: paymentDto,
      newBalancePaise: ledgerResult.newBalancePaise,
      memorySyncStatus,
      memoryLearningUntil,
      requestId,
    },
    requestId,
    201,
  );
});

export const handleUndoPayment = withApiHandler<{ paymentId: string }>(
  async (req, ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const { paymentId: rawPaymentId } = await ctx.params;
    const paymentId = parseUuidParam(rawPaymentId, 'payment ID');
    const input = await parseJsonBody(req, undoPaymentRequestSchema);

    const ledgerResult = await undoPaymentInLedger({
      shopId: session.shopId,
      paymentId,
      reason: input.reason,
    });

    const paymentDto: PaymentDto = {
      id: ledgerResult.payment.id,
      orderId: ledgerResult.payment.orderId,
      amountPaise: ledgerResult.payment.amountPaise,
      method: ledgerResult.payment.method,
      note: ledgerResult.payment.note,
      isUndone: ledgerResult.payment.isUndone,
      undoneReason: ledgerResult.payment.undoneReason,
      undoneAt: ledgerResult.payment.undoneAt
        ? ledgerResult.payment.undoneAt.toISOString()
        : null,
      recordedAt: ledgerResult.payment.recordedAt.toISOString(),
    };

    const customerRows = await db
      .select({
        name: customers.name,
        geniffySpaceId: customers.geniffySpaceId,
      })
      .from(customers)
      .where(eq(customers.id, ledgerResult.payment.customerId))
      .limit(1);

    const customer = customerRows[0];
    let memorySyncStatus: 'pending' | 'synced' | 'failed' = 'synced';
    let memoryLearningUntil: string | null = null;

    if (customer) {
      const syncRes = await syncOrEnqueueCorrect({
        shopId: session.shopId,
        customerId: ledgerResult.payment.customerId,
        spaceId: customer.geniffySpaceId,
        input: {
          title: `Payment undone for ${customer.name}`,
          externalId: `payment-${ledgerResult.payment.id}`,
          matchQuery: `Payment update: ${customer.name}`,
          text: `CORRECTION: A recorded payment of ₹${(ledgerResult.payment.amountPaise / 100).toFixed(2)} for ${customer.name} was UNDONE. Reason: ${input.reason.trim()}. ${formatBalanceNote(ledgerResult.newBalancePaise)}`,
        },
        markLearning: true,
      });
      memorySyncStatus = syncRes.memorySyncStatus;
      memoryLearningUntil = syncRes.memoryLearningUntil
        ? syncRes.memoryLearningUntil.toISOString()
        : null;
    }

    return jsonWithRequestId(
      {
        ok: true,
        payment: paymentDto,
        newBalancePaise: ledgerResult.newBalancePaise,
        memorySyncStatus,
        memoryLearningUntil,
        requestId,
      },
      requestId,
      200,
    );
  },
);

export const handleCreateCustomerPromise = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawCustomerId } = await ctx.params;
  const customerId = parseUuidParam(rawCustomerId, 'customer ID');
  const input = await parseJsonBody(req, createPromiseRequestSchema);

  const customerRows = await db
    .select()
    .from(customers)
    .where(
      and(eq(customers.id, customerId), eq(customers.shopId, session.shopId)),
    )
    .limit(1);

  const customer = customerRows[0];
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }

  const inserted = await db
    .insert(paymentPromises)
    .values({
      shopId: session.shopId,
      customerId,
      promisedAmountPaise: input.promisedAmountPaise,
      promisedDate: input.promisedDate,
      status: 'pending',
      note: input.note?.trim() || null,
    })
    .returning();

  const promise = inserted[0];
  if (!promise) {
    throw new Error('Failed to create payment promise.');
  }

  const syncRes = await syncOrEnqueueAdd({
    shopId: session.shopId,
    customerId,
    spaceId: customer.geniffySpaceId,
    input: {
      title: `Payment promise from ${customer.name}`,
      externalId: `promise-${promise.id}`,
      labels: { kind: 'promise' },
      text: `${customer.name} promised to pay ₹${(promise.promisedAmountPaise / 100).toFixed(2)} on ${promise.promisedDate}.${promise.note ? ` Note: ${promise.note}` : ''}`,
    },
    markLearning: true,
  });

  const promiseDto: PaymentPromiseDto = {
    id: promise.id,
    promisedAmountPaise: promise.promisedAmountPaise,
    promisedDate: promise.promisedDate,
    status: promise.status,
    note: promise.note,
    createdAt: promise.createdAt.toISOString(),
  };

  return jsonWithRequestId(
    {
      ok: true,
      promise: promiseDto,
      memorySyncStatus: syncRes.memorySyncStatus,
      memoryLearningUntil: syncRes.memoryLearningUntil
        ? syncRes.memoryLearningUntil.toISOString()
        : null,
      requestId,
    },
    requestId,
    201,
  );
});
