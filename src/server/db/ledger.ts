import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type {
  LanguageCode,
  OrderItemMutationInput,
  PaymentMethod,
} from '../contracts';
import {
  ConflictError,
  NotFoundError,
  UnpricedItemsError,
  ValidationError,
} from '../errors';
import {
  customers,
  db,
  ledgerEntries,
  orderItems,
  orderRevisions,
  orders,
  paymentPromises,
  payments,
  type OrderItemSnapshot,
  type TabSyncDatabase,
} from './index';

type DbTransaction = Parameters<Parameters<TabSyncDatabase['transaction']>[0]>[0];

// ---------------------------------------------------------------------------
// Deterministic Integer-Paise Arithmetic
// ---------------------------------------------------------------------------

export function computeLineTotalPaise(
  quantity: number,
  unitPricePaise: number,
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new ValidationError('Quantity must be greater than zero.');
  }
  if (!Number.isInteger(unitPricePaise) || unitPricePaise < 0) {
    throw new ValidationError('Unit price must be a non-negative integer in paise.');
  }
  return Math.round(quantity * unitPricePaise);
}

export function computeOrderTotalPaise(
  items: ReadonlyArray<{ lineTotalPaise: number }>,
): number {
  let total = 0;
  for (const item of items) {
    if (!Number.isInteger(item.lineTotalPaise) || item.lineTotalPaise < 0) {
      throw new ValidationError('Line total must be a non-negative integer in paise.');
    }
    total += item.lineTotalPaise;
  }
  return total;
}

export function formatQuantityDecimal(quantity: number): string {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new ValidationError('Quantity must be greater than zero.');
  }
  return quantity.toFixed(3);
}

// ---------------------------------------------------------------------------
// Row-Level Locks & Authoritative Balance Recomputation
// ---------------------------------------------------------------------------

export async function acquireCustomerLock(
  tx: DbTransaction,
  shopId: string,
  customerId: string,
): Promise<void> {
  const locked = await tx.execute(
    sql`SELECT id FROM customers WHERE id = ${customerId} AND shop_id = ${shopId} FOR UPDATE`,
  );
  if (locked.length === 0) {
    throw new NotFoundError('Customer not found.');
  }
}

export async function recomputeCustomerBalance(
  tx: DbTransaction,
  shopId: string,
  customerId: string,
): Promise<number> {
  const rows = await tx
    .select({
      total: sql<number>`COALESCE(SUM(${ledgerEntries.deltaPaise}), 0)::int`,
    })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.shopId, shopId),
        eq(ledgerEntries.customerId, customerId),
      ),
    );

  const balancePaise = rows[0]?.total ?? 0;

  await tx
    .update(customers)
    .set({
      cachedBalancePaise: balancePaise,
      updatedAt: new Date(),
    })
    .where(
      and(eq(customers.id, customerId), eq(customers.shopId, shopId)),
    );

  return balancePaise;
}

// ---------------------------------------------------------------------------
// Customer Onboarding
// ---------------------------------------------------------------------------

export async function createCustomerWithOpeningBalance(params: {
  shopId: string;
  name: string;
  phone: string;
  magicTokenHash: string;
  magicTokenEncrypted: string;
  openingBalancePaise: number;
  preferredLanguage: LanguageCode;
  quickNote?: string;
  memoryLearningUntil?: Date | null;
}): Promise<typeof customers.$inferSelect> {
  if (!Number.isInteger(params.openingBalancePaise)) {
    throw new ValidationError('Opening balance must be whole paise.');
  }

  return db.transaction(async (tx) => {
    const customerId = randomUUID();
    const geniffySpaceId = `shop_${params.shopId}__cust_${customerId}`;

    const inserted = await tx
      .insert(customers)
      .values({
        id: customerId,
        shopId: params.shopId,
        name: params.name.trim(),
        phone: params.phone.trim(),
        magicTokenHash: params.magicTokenHash,
        magicTokenEncrypted: params.magicTokenEncrypted,
        geniffySpaceId,
        openingBalancePaise: params.openingBalancePaise,
        cachedBalancePaise: params.openingBalancePaise,
        preferredLanguage: params.preferredLanguage,
        quickNote: params.quickNote?.trim() || null,
        memoryLearningUntil: params.memoryLearningUntil ?? null,
      })
      .returning();

    const customer = inserted[0];
    if (!customer) {
      throw new Error('Failed to create customer record.');
    }

    if (params.openingBalancePaise !== 0) {
      await tx.insert(ledgerEntries).values({
        shopId: params.shopId,
        customerId: customer.id,
        entryType: 'opening_balance',
        referenceId: null,
        deltaPaise: params.openingBalancePaise,
        note: 'Opening balance carried over from paper diary',
      });
      const exactBalance = await recomputeCustomerBalance(
        tx,
        params.shopId,
        customer.id,
      );
      customer.cachedBalancePaise = exactBalance;
    }

    return customer;
  });
}

// ---------------------------------------------------------------------------
// Order Confirmation, Editing & Cancellation
// ---------------------------------------------------------------------------

interface NormalizedOrderItem {
  catalogItemId: string | null;
  itemName: string;
  quantity: number;
  unit: string;
  unitPricePaise: number;
  lineTotalPaise: number;
  isUnpriced: boolean;
}

function normalizeMutationItems(
  items: ReadonlyArray<OrderItemMutationInput>,
): NormalizedOrderItem[] {
  if (items.length === 0) {
    throw new ValidationError('Order must contain at least one item.');
  }
  return items.map((item) => {
    const unitPricePaise = item.unitPricePaise ?? 0;
    const isUnpriced = unitPricePaise <= 0;
    const lineTotalPaise = computeLineTotalPaise(item.quantity, unitPricePaise);
    return {
      catalogItemId: item.catalogItemId ?? null,
      itemName: item.itemName.trim(),
      quantity: item.quantity,
      unit: item.unit.trim(),
      unitPricePaise,
      lineTotalPaise,
      isUnpriced,
    };
  });
}

export async function confirmOrderInLedger(params: {
  shopId: string;
  customerId: string;
  orderId: string;
  idempotencyKey?: string;
  items?: ReadonlyArray<OrderItemMutationInput>;
}): Promise<{
  orderId: string;
  status: 'confirmed';
  totalPaise: number;
  newBalancePaise: number;
  rawInputText: string;
  confirmedItems: NormalizedOrderItem[];
  replayed: boolean;
}> {
  return db.transaction(async (tx) => {
    await acquireCustomerLock(tx, params.shopId, params.customerId);

    if (params.idempotencyKey) {
      const existingRows = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.shopId, params.shopId),
            eq(orders.idempotencyKey, params.idempotencyKey),
          ),
        )
        .limit(1);

      const existing = existingRows[0];
      if (existing) {
        if (existing.customerId !== params.customerId || existing.id !== params.orderId) {
          throw new ConflictError('Idempotency key was already used for another order.');
        }
        const existingItems = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, existing.id));
        const balRows = await tx
          .select({ cachedBalancePaise: customers.cachedBalancePaise })
          .from(customers)
          .where(eq(customers.id, params.customerId))
          .limit(1);

        return {
          orderId: existing.id,
          status: 'confirmed',
          totalPaise: existing.totalPaise,
          newBalancePaise: balRows[0]?.cachedBalancePaise ?? 0,
          rawInputText: existing.rawInputText,
          confirmedItems: existingItems.map((row) => ({
            catalogItemId: row.catalogItemId,
            itemName: row.itemName,
            quantity: Number(row.quantity),
            unit: row.unit,
            unitPricePaise: row.unitPricePaise,
            lineTotalPaise: row.lineTotalPaise,
            isUnpriced: row.isUnpriced,
          })),
          replayed: true,
        };
      }
    }

    const orderRows = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.id, params.orderId),
          eq(orders.shopId, params.shopId),
          eq(orders.customerId, params.customerId),
        ),
      )
      .limit(1);

    const order = orderRows[0];
    if (!order) {
      throw new NotFoundError('Draft order not found.');
    }
    if (order.status !== 'draft' && order.status !== 'needs_owner_approval') {
      throw new ConflictError('This order has already been processed.');
    }

    let resolvedItems: NormalizedOrderItem[];
    if (params.items) {
      resolvedItems = normalizeMutationItems(params.items);
    } else {
      const dbItems = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      if (dbItems.length === 0) {
        throw new ValidationError('Order must contain at least one item.');
      }
      resolvedItems = dbItems.map((row) => {
        const qty = Number(row.quantity);
        const lineTotalPaise = computeLineTotalPaise(qty, row.unitPricePaise);
        return {
          catalogItemId: row.catalogItemId,
          itemName: row.itemName,
          quantity: qty,
          unit: row.unit,
          unitPricePaise: row.unitPricePaise,
          lineTotalPaise,
          isUnpriced: row.isUnpriced || row.unitPricePaise <= 0,
        };
      });
    }

    if (resolvedItems.some((item) => item.isUnpriced || item.unitPricePaise <= 0)) {
      throw new UnpricedItemsError(
        'Please enter prices for all unpriced items before confirming.',
      );
    }

    const totalPaise = computeOrderTotalPaise(resolvedItems);

    if (params.items) {
      await tx.delete(orderItems).where(eq(orderItems.orderId, order.id));
      await tx.insert(orderItems).values(
        resolvedItems.map((item) => ({
          orderId: order.id,
          catalogItemId: item.catalogItemId,
          itemName: item.itemName,
          quantity: formatQuantityDecimal(item.quantity),
          unit: item.unit,
          unitPricePaise: item.unitPricePaise,
          lineTotalPaise: item.lineTotalPaise,
          isUnpriced: false,
        })),
      );
    }

    const now = new Date();
    await tx
      .update(orders)
      .set({
        status: 'confirmed',
        totalPaise,
        idempotencyKey: params.idempotencyKey ?? null,
        confirmedAt: now,
        updatedAt: now,
      })
      .where(eq(orders.id, order.id));

    await tx.insert(ledgerEntries).values({
      shopId: params.shopId,
      customerId: params.customerId,
      entryType: 'order_confirmed',
      referenceId: order.id,
      deltaPaise: totalPaise,
      note: 'Order confirmed',
    });

    const newBalancePaise = await recomputeCustomerBalance(
      tx,
      params.shopId,
      params.customerId,
    );

    return {
      orderId: order.id,
      status: 'confirmed',
      totalPaise,
      newBalancePaise,
      rawInputText: order.rawInputText,
      confirmedItems: resolvedItems,
      replayed: false,
    };
  });
}

export async function editConfirmedOrderInLedger(params: {
  shopId: string;
  orderId: string;
  reason: string;
  items: ReadonlyArray<OrderItemMutationInput>;
}): Promise<{
  orderId: string;
  customerId: string;
  previousTotalPaise: number;
  newTotalPaise: number;
  newBalancePaise: number;
  editedItems: NormalizedOrderItem[];
}> {
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new ValidationError('Please provide a reason for editing this order.');
  }
  const normalizedItems = normalizeMutationItems(params.items);
  if (normalizedItems.some((item) => item.isUnpriced || item.unitPricePaise <= 0)) {
    throw new UnpricedItemsError('All edited items must have a price greater than zero.');
  }

  return db.transaction(async (tx) => {
    const preRows = await tx
      .select({ id: orders.id, customerId: orders.customerId })
      .from(orders)
      .where(and(eq(orders.id, params.orderId), eq(orders.shopId, params.shopId)))
      .limit(1);

    const preOrder = preRows[0];
    if (!preOrder) {
      throw new NotFoundError('Order not found.');
    }

    await acquireCustomerLock(tx, params.shopId, preOrder.customerId);

    const orderRows = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, params.orderId), eq(orders.shopId, params.shopId)))
      .limit(1);
    const order = orderRows[0];
    if (!order) {
      throw new NotFoundError('Order not found.');
    }

    if (order.status !== 'confirmed' && order.status !== 'delivered') {
      throw new ConflictError('Only confirmed or delivered orders can be edited.');
    }

    const prevItemRows = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    const previousItemsSnapshot: OrderItemSnapshot[] = prevItemRows.map((row) => ({
      catalogItemId: row.catalogItemId,
      itemName: row.itemName,
      quantity: row.quantity,
      unit: row.unit,
      unitPricePaise: row.unitPricePaise,
      lineTotalPaise: row.lineTotalPaise,
      isUnpriced: row.isUnpriced,
    }));

    const newTotalPaise = computeOrderTotalPaise(normalizedItems);
    const previousTotalPaise = order.totalPaise;
    const deltaPaise = newTotalPaise - previousTotalPaise;

    const insertedRevisions = await tx
      .insert(orderRevisions)
      .values({
        orderId: order.id,
        previousTotalPaise,
        newTotalPaise,
        previousItemsSnapshot,
        reason: cleanReason,
      })
      .returning();

    const revision = insertedRevisions[0];
    if (!revision) {
      throw new Error('Failed to record order revision.');
    }

    await tx.delete(orderItems).where(eq(orderItems.orderId, order.id));
    await tx.insert(orderItems).values(
      normalizedItems.map((item) => ({
        orderId: order.id,
        catalogItemId: item.catalogItemId,
        itemName: item.itemName,
        quantity: formatQuantityDecimal(item.quantity),
        unit: item.unit,
        unitPricePaise: item.unitPricePaise,
        lineTotalPaise: item.lineTotalPaise,
        isUnpriced: false,
      })),
    );

    await tx
      .update(orders)
      .set({
        totalPaise: newTotalPaise,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));

    if (deltaPaise !== 0) {
      await tx.insert(ledgerEntries).values({
        shopId: params.shopId,
        customerId: order.customerId,
        entryType: 'order_edit_delta',
        referenceId: revision.id,
        deltaPaise,
        note: cleanReason,
      });
    }

    const newBalancePaise = await recomputeCustomerBalance(
      tx,
      params.shopId,
      order.customerId,
    );

    return {
      orderId: order.id,
      customerId: order.customerId,
      previousTotalPaise,
      newTotalPaise,
      newBalancePaise,
      editedItems: normalizedItems,
    };
  });
}

export async function cancelOrderInLedger(params: {
  shopId: string;
  orderId: string;
  reason: string;
}): Promise<{
  orderId: string;
  customerId: string;
  cancelledTotalPaise: number;
  newBalancePaise: number;
}> {
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new ValidationError('Please provide a reason to cancel this order.');
  }

  return db.transaction(async (tx) => {
    const preRows = await tx
      .select({ id: orders.id, customerId: orders.customerId })
      .from(orders)
      .where(and(eq(orders.id, params.orderId), eq(orders.shopId, params.shopId)))
      .limit(1);

    const preOrder = preRows[0];
    if (!preOrder) {
      throw new NotFoundError('Order not found.');
    }

    await acquireCustomerLock(tx, params.shopId, preOrder.customerId);

    const orderRows = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, params.orderId), eq(orders.shopId, params.shopId)))
      .limit(1);
    const order = orderRows[0];
    if (!order) {
      throw new NotFoundError('Order not found.');
    }

    if (
      order.status !== 'confirmed' &&
      order.status !== 'delivered' &&
      order.status !== 'needs_owner_approval'
    ) {
      throw new ConflictError(
        'Only confirmed, delivered, or pending-approval orders can be cancelled.',
      );
    }

    const wasPostedToLedger =
      order.status === 'confirmed' || order.status === 'delivered';

    const prevItemRows = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    const previousItemsSnapshot: OrderItemSnapshot[] = prevItemRows.map((row) => ({
      catalogItemId: row.catalogItemId,
      itemName: row.itemName,
      quantity: row.quantity,
      unit: row.unit,
      unitPricePaise: row.unitPricePaise,
      lineTotalPaise: row.lineTotalPaise,
      isUnpriced: row.isUnpriced,
    }));

    await tx.insert(orderRevisions).values({
      orderId: order.id,
      previousTotalPaise: order.totalPaise,
      newTotalPaise: 0,
      previousItemsSnapshot,
      reason: cleanReason,
    });

    const now = new Date();
    await tx
      .update(orders)
      .set({
        status: 'cancelled',
        cancellationReason: cleanReason,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(orders.id, order.id));

    if (wasPostedToLedger && order.totalPaise > 0) {
      await tx.insert(ledgerEntries).values({
        shopId: params.shopId,
        customerId: order.customerId,
        entryType: 'order_cancelled',
        referenceId: order.id,
        deltaPaise: -order.totalPaise,
        note: cleanReason,
      });
    }

    const newBalancePaise = await recomputeCustomerBalance(
      tx,
      params.shopId,
      order.customerId,
    );

    return {
      orderId: order.id,
      customerId: order.customerId,
      cancelledTotalPaise: order.totalPaise,
      newBalancePaise,
    };
  });
}

// ---------------------------------------------------------------------------
// Payments & Payment Undo
// ---------------------------------------------------------------------------

export async function recordPaymentInLedger(params: {
  shopId: string;
  customerId: string;
  amountPaise: number;
  method: PaymentMethod;
  orderId?: string;
  note?: string;
  idempotencyKey?: string;
}): Promise<{
  payment: typeof payments.$inferSelect;
  newBalancePaise: number;
  replayed: boolean;
}> {
  if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
    throw new ValidationError('Payment amount must be greater than zero.');
  }

  return db.transaction(async (tx) => {
    await acquireCustomerLock(tx, params.shopId, params.customerId);

    if (params.idempotencyKey) {
      const existingRows = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.shopId, params.shopId),
            eq(payments.idempotencyKey, params.idempotencyKey),
          ),
        )
        .limit(1);

      const existing = existingRows[0];
      if (existing) {
        if (existing.customerId !== params.customerId) {
          throw new ConflictError('Idempotency key was already used for another customer.');
        }
        const balRows = await tx
          .select({ cachedBalancePaise: customers.cachedBalancePaise })
          .from(customers)
          .where(eq(customers.id, params.customerId))
          .limit(1);

        return {
          payment: existing,
          newBalancePaise: balRows[0]?.cachedBalancePaise ?? 0,
          replayed: true,
        };
      }
    }

    if (params.orderId) {
      const orderRows = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.id, params.orderId),
            eq(orders.shopId, params.shopId),
            eq(orders.customerId, params.customerId),
          ),
        )
        .limit(1);
      if (!orderRows[0]) {
        throw new NotFoundError('Linked order not found for this customer.');
      }
    }

    const cleanNote = params.note?.trim() || null;
    const inserted = await tx
      .insert(payments)
      .values({
        shopId: params.shopId,
        customerId: params.customerId,
        orderId: params.orderId ?? null,
        amountPaise: params.amountPaise,
        method: params.method,
        note: cleanNote,
        idempotencyKey: params.idempotencyKey ?? null,
      })
      .returning();

    const payment = inserted[0];
    if (!payment) {
      throw new Error('Failed to record payment.');
    }

    await tx.insert(ledgerEntries).values({
      shopId: params.shopId,
      customerId: params.customerId,
      entryType: 'payment_received',
      referenceId: payment.id,
      deltaPaise: -params.amountPaise,
      note: cleanNote ?? `Payment via ${params.method.toUpperCase()}`,
    });

    const newBalancePaise = await recomputeCustomerBalance(
      tx,
      params.shopId,
      params.customerId,
    );

    if (newBalancePaise <= 0) {
      await tx
        .update(paymentPromises)
        .set({ status: 'fulfilled', updatedAt: new Date() })
        .where(
          and(
            eq(paymentPromises.shopId, params.shopId),
            eq(paymentPromises.customerId, params.customerId),
            eq(paymentPromises.status, 'pending'),
          ),
        );
    }

    return {
      payment,
      newBalancePaise,
      replayed: false,
    };
  });
}

export async function undoPaymentInLedger(params: {
  shopId: string;
  paymentId: string;
  reason: string;
}): Promise<{
  payment: typeof payments.$inferSelect;
  newBalancePaise: number;
}> {
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new ValidationError('Please provide a reason to undo this payment.');
  }

  return db.transaction(async (tx) => {
    const preRows = await tx
      .select({ id: payments.id, customerId: payments.customerId })
      .from(payments)
      .where(and(eq(payments.id, params.paymentId), eq(payments.shopId, params.shopId)))
      .limit(1);

    const prePayment = preRows[0];
    if (!prePayment) {
      throw new NotFoundError('Payment record not found.');
    }

    await acquireCustomerLock(tx, params.shopId, prePayment.customerId);

    const paymentRows = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.id, params.paymentId), eq(payments.shopId, params.shopId)))
      .limit(1);
    const payment = paymentRows[0];
    if (!payment) {
      throw new NotFoundError('Payment record not found.');
    }

    if (payment.isUndone) {
      throw new ConflictError('This payment has already been undone.');
    }

    const now = new Date();
    const updated = await tx
      .update(payments)
      .set({
        isUndone: true,
        undoneReason: cleanReason,
        undoneAt: now,
      })
      .where(eq(payments.id, payment.id))
      .returning();

    const updatedPayment = updated[0] ?? payment;

    await tx.insert(ledgerEntries).values({
      shopId: params.shopId,
      customerId: payment.customerId,
      entryType: 'payment_undone',
      referenceId: payment.id,
      deltaPaise: payment.amountPaise,
      note: cleanReason,
    });

    const newBalancePaise = await recomputeCustomerBalance(
      tx,
      params.shopId,
      payment.customerId,
    );

    return {
      payment: updatedPayment,
      newBalancePaise,
    };
  });
}

// ---------------------------------------------------------------------------
// Khata Diary OCR Ledger Adjustment
// ---------------------------------------------------------------------------

export async function recordDiaryBalanceAdjustmentInLedger(params: {
  shopId: string;
  customerId: string;
  deltaPaise: number;
  note: string;
  quickNoteAppend?: string | null;
}): Promise<{ newBalancePaise: number }> {
  if (!Number.isInteger(params.deltaPaise)) {
    throw new ValidationError('Diary balance delta must be whole paise.');
  }

  return db.transaction(async (tx) => {
    await acquireCustomerLock(tx, params.shopId, params.customerId);

    const existingRows = await tx
      .select({ quickNote: customers.quickNote })
      .from(customers)
      .where(
        and(eq(customers.id, params.customerId), eq(customers.shopId, params.shopId)),
      )
      .limit(1);

    const currentCustomer = existingRows[0];
    if (!currentCustomer) {
      throw new NotFoundError('Customer not found.');
    }

    if (params.deltaPaise !== 0) {
      await tx.insert(ledgerEntries).values({
        shopId: params.shopId,
        customerId: params.customerId,
        entryType: 'opening_balance',
        referenceId: null,
        deltaPaise: params.deltaPaise,
        note: params.note.trim() || 'Khata diary OCR balance update',
      });
    }

    if (params.quickNoteAppend?.trim()) {
      const addition = params.quickNoteAppend.trim();
      const mergedNote = currentCustomer.quickNote?.trim()
        ? currentCustomer.quickNote.includes(addition)
          ? currentCustomer.quickNote
          : `${currentCustomer.quickNote.trim()} | ${addition}`.slice(0, 1000)
        : addition.slice(0, 1000);

      await tx
        .update(customers)
        .set({ quickNote: mergedNote, updatedAt: new Date() })
        .where(
          and(eq(customers.id, params.customerId), eq(customers.shopId, params.shopId)),
        );
    }

    const newBalancePaise = await recomputeCustomerBalance(
      tx,
      params.shopId,
      params.customerId,
    );

    return { newBalancePaise };
  });
}
