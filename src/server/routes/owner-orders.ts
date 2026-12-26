import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { syncOrEnqueueAdd, syncOrEnqueueCorrect } from '@/memory/sync-queue';
import { requireOwnerSession } from '../auth/owner-session';
import {
  cancelOrderRequestSchema,
  editOrderRequestSchema,
} from '../contracts';
import { customers, db, orders } from '../db';
import {
  cancelOrderInLedger,
  editConfirmedOrderInLedger,
} from '../db/ledger';
import {
  ConflictError,
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  ValidationError,
  withApiHandler,
} from '../errors';
import { reconcileCustomerPromisesAndPattern } from '../payment-pattern/service';

const uuidSchema = z.string().uuid('Invalid order ID format.');

function parseOrderId(rawId: string | undefined): string {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new ValidationError('Invalid order ID format.');
  }
  return parsed.data;
}

export const handleDeliverOrder = withApiHandler<{ orderId: string }>(
  async (req, ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const { orderId: rawId } = await ctx.params;
    const orderId = parseOrderId(rawId);

    const rows = await db
      .select({
        order: orders,
        customerName: customers.name,
        geniffySpaceId: customers.geniffySpaceId,
      })
      .from(orders)
      .innerJoin(customers, eq(orders.customerId, customers.id))
      .where(and(eq(orders.id, orderId), eq(orders.shopId, session.shopId)))
      .limit(1);

    const found = rows[0];
    if (!found) {
      throw new NotFoundError('Order not found.');
    }

    if (found.order.status !== 'confirmed') {
      throw new ConflictError(
        'Only confirmed orders can be marked as delivered.',
      );
    }

    const now = new Date();
    await db
      .update(orders)
      .set({
        status: 'delivered',
        deliveredAt: now,
        updatedAt: now,
      })
      .where(and(eq(orders.id, orderId), eq(orders.shopId, session.shopId)));

    const syncRes = await syncOrEnqueueAdd({
      shopId: session.shopId,
      customerId: found.order.customerId,
      spaceId: found.geniffySpaceId,
      input: {
        title: `Delivered order #${orderId.slice(0, 8)}`,
        text: `Order #${orderId.slice(0, 8)} for ${found.customerName} (₹${(found.order.totalPaise / 100).toFixed(2)}) was marked delivered on ${now.toISOString().slice(0, 10)}.`,
        externalId: `order-delivered-${orderId}`,
        labels: { kind: 'order', status: 'delivered' },
      },
      markLearning: false,
    });

    return jsonWithRequestId(
      {
        ok: true,
        orderId,
        status: 'delivered' as const,
        deliveredAt: now.toISOString(),
        memorySyncStatus: syncRes.memorySyncStatus,
        requestId,
      },
      requestId,
      200,
    );
  },
);

export const handleEditOrder = withApiHandler<{ orderId: string }>(
  async (req, ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const { orderId: rawId } = await ctx.params;
    const orderId = parseOrderId(rawId);
    const input = await parseJsonBody(req, editOrderRequestSchema);

    const ledgerResult = await editConfirmedOrderInLedger({
      shopId: session.shopId,
      orderId,
      reason: input.reason,
      items: input.items,
    });

    const customerRows = await db
      .select({
        name: customers.name,
        geniffySpaceId: customers.geniffySpaceId,
      })
      .from(customers)
      .where(eq(customers.id, ledgerResult.customerId))
      .limit(1);

    const customer = customerRows[0];
    let memorySyncStatus: 'pending' | 'synced' | 'failed' = 'synced';
    let memoryLearningUntil: string | null = null;

    if (customer) {
      const itemsSummary = ledgerResult.editedItems
        .map((item) => `${item.quantity} ${item.unit} ${item.itemName}`)
        .join(', ');

      const syncRes = await syncOrEnqueueCorrect({
        shopId: session.shopId,
        customerId: ledgerResult.customerId,
        spaceId: customer.geniffySpaceId,
        input: {
          title: `Edited order #${orderId.slice(0, 8)}`,
          externalId: `order-${orderId}`,
          matchQuery: `order #${orderId.slice(0, 8)}`,
          text: `CORRECTION: Order #${orderId.slice(0, 8)} for ${customer.name} was edited. Reason: ${input.reason.trim()}. Updated items: ${itemsSummary}. Updated total: ₹${(ledgerResult.newTotalPaise / 100).toFixed(2)} (was ₹${(ledgerResult.previousTotalPaise / 100).toFixed(2)}).`,
        },
        markLearning: true,
      });
      memorySyncStatus = syncRes.memorySyncStatus;
      memoryLearningUntil = syncRes.memoryLearningUntil
        ? syncRes.memoryLearningUntil.toISOString()
        : null;
    }

    await reconcileCustomerPromisesAndPattern(
      session.shopId,
      ledgerResult.customerId,
    );

    return jsonWithRequestId(
      {
        ok: true,
        orderId: ledgerResult.orderId,
        previousTotalPaise: ledgerResult.previousTotalPaise,
        totalPaise: ledgerResult.newTotalPaise,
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

export const handleCancelOrder = withApiHandler<{ orderId: string }>(
  async (req, ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const { orderId: rawId } = await ctx.params;
    const orderId = parseOrderId(rawId);
    const input = await parseJsonBody(req, cancelOrderRequestSchema);

    const ledgerResult = await cancelOrderInLedger({
      shopId: session.shopId,
      orderId,
      reason: input.reason,
    });

    const customerRows = await db
      .select({
        name: customers.name,
        geniffySpaceId: customers.geniffySpaceId,
      })
      .from(customers)
      .where(eq(customers.id, ledgerResult.customerId))
      .limit(1);

    const customer = customerRows[0];
    let memorySyncStatus: 'pending' | 'synced' | 'failed' = 'synced';
    let memoryLearningUntil: string | null = null;

    if (customer) {
      const syncRes = await syncOrEnqueueCorrect({
        shopId: session.shopId,
        customerId: ledgerResult.customerId,
        spaceId: customer.geniffySpaceId,
        input: {
          title: `Cancelled order #${orderId.slice(0, 8)}`,
          externalId: `order-${orderId}`,
          matchQuery: `order #${orderId.slice(0, 8)}`,
          text: `CORRECTION: Order #${orderId.slice(0, 8)} for ${customer.name} (₹${(ledgerResult.cancelledTotalPaise / 100).toFixed(2)}) was CANCELLED. Reason: ${input.reason.trim()}.`,
        },
        markLearning: true,
      });
      memorySyncStatus = syncRes.memorySyncStatus;
      memoryLearningUntil = syncRes.memoryLearningUntil
        ? syncRes.memoryLearningUntil.toISOString()
        : null;
    }

    await reconcileCustomerPromisesAndPattern(
      session.shopId,
      ledgerResult.customerId,
    );

    return jsonWithRequestId(
      {
        ok: true,
        orderId: ledgerResult.orderId,
        status: 'cancelled' as const,
        cancelledTotalPaise: ledgerResult.cancelledTotalPaise,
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
