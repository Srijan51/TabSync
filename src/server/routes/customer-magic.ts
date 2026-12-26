import 'server-only';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { checkMemoryHealth } from '@/memory/client';
import { assertSpaceBelongsToCustomer } from '@/memory/spaces';
import { syncOrEnqueueForget } from '@/memory/sync-queue';
import { requireCustomerByMagicToken } from '../auth/magic-link';
import {
  forgetConfirmSchema,
  type CatalogItemDto,
  type CustomerMagicProfileResponse,
  type OrderDto,
  type OrderItemDto,
  type PaymentDto,
} from '../contracts';
import {
  catalogItems,
  creditOverrides,
  customers,
  db,
  orderItems,
  orders,
  paymentPromises,
  payments,
} from '../db';
import { getOrderSourceNote, clearCustomerClarificationState } from '../orders/clarification-store';
import {
  jsonWithRequestId,
  parseJsonBody,
  withApiHandler,
} from '../errors';

export const handleGetMagicProfile = withApiHandler<{ token: string }>(
  async (_req, ctx, requestId) => {
    const { token } = await ctx.params;
    const { customer, shopName } = await requireCustomerByMagicToken(token);

    const [orderRows, paymentRows, memoryHealth] = await Promise.all([
      db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.shopId, customer.shopId),
            eq(orders.customerId, customer.id),
            ne(orders.status, 'draft'),
          ),
        )
        .orderBy(desc(orders.createdAt))
        .limit(10),
      db
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.shopId, customer.shopId),
            eq(payments.customerId, customer.id),
          ),
        )
        .orderBy(desc(payments.recordedAt))
        .limit(20),
      checkMemoryHealth(),
    ]);

    const orderIds = orderRows.map((o) => o.id);
    const itemsByOrder = new Map<string, OrderItemDto[]>();
    if (orderIds.length > 0) {
      const itemRows = await db
        .select()
        .from(orderItems)
        .where(inArray(orderItems.orderId, orderIds));
      for (const item of itemRows) {
        const list = itemsByOrder.get(item.orderId) ?? [];
        list.push({
          id: item.id,
          catalogItemId: item.catalogItemId,
          itemName: item.itemName,
          quantity: Number(item.quantity),
          unit: item.unit,
          unitPricePaise: item.unitPricePaise,
          lineTotalPaise: item.lineTotalPaise,
          isUnpriced: item.isUnpriced,
        });
        itemsByOrder.set(item.orderId, list);
      }
    }

    const recentOrders: OrderDto[] = orderRows.map((o) => ({
      id: o.id,
      source: o.source,
      status: o.status,
      rawInputText: o.rawInputText,
      draftedFromMemory: o.draftedFromMemory,
      draftSourceNote: getOrderSourceNote(o.id),
      totalPaise: o.totalPaise,
      cancellationReason: o.cancellationReason,
      confirmedAt: o.confirmedAt ? o.confirmedAt.toISOString() : null,
      deliveredAt: o.deliveredAt ? o.deliveredAt.toISOString() : null,
      cancelledAt: o.cancelledAt ? o.cancelledAt.toISOString() : null,
      createdAt: o.createdAt.toISOString(),
      items: itemsByOrder.get(o.id) ?? [],
    }));

    const recentPayments: PaymentDto[] = paymentRows.map((p) => ({
      id: p.id,
      orderId: p.orderId,
      amountPaise: p.amountPaise,
      method: p.method,
      note: p.note,
      isUndone: p.isUndone,
      undoneReason: p.undoneReason,
      undoneAt: p.undoneAt ? p.undoneAt.toISOString() : null,
      recordedAt: p.recordedAt.toISOString(),
    }));

    const payload: CustomerMagicProfileResponse = {
      ok: true,
      shopName,
      customerName: customer.name,
      balancePaise: customer.cachedBalancePaise,
      preferredLanguage: customer.preferredLanguage,
      memoryLearningUntil: customer.memoryLearningUntil
        ? customer.memoryLearningUntil.toISOString()
        : null,
      memoryOnline: memoryHealth === 'online',
      recentOrders,
      recentPayments,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);

export const handleForgetMagicCustomer = withApiHandler<{ token: string }>(
  async (req, ctx, requestId) => {
    const { token } = await ctx.params;
    const { customer } = await requireCustomerByMagicToken(token);
    await parseJsonBody(req, forgetConfirmSchema);

    assertSpaceBelongsToCustomer(
      customer.geniffySpaceId,
      customer.shopId,
      customer.id,
    );

    const syncRes = await syncOrEnqueueForget({
      shopId: customer.shopId,
      customerId: customer.id,
      spaceId: customer.geniffySpaceId,
    });

    clearCustomerClarificationState(customer.shopId, customer.id);

    await db
      .delete(creditOverrides)
      .where(
        and(
          eq(creditOverrides.customerId, customer.id),
          eq(creditOverrides.shopId, customer.shopId),
        ),
      );

    await db
      .delete(paymentPromises)
      .where(
        and(
          eq(paymentPromises.customerId, customer.id),
          eq(paymentPromises.shopId, customer.shopId),
        ),
      );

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
          eq(customers.shopId, customer.shopId),
        ),
      );

    return jsonWithRequestId(
      {
        ok: true,
        forgotten: true,
        memorySyncStatus: syncRes.memorySyncStatus,
        message: 'Your personal ordering history has been erased from memory.',
        requestId,
      },
      requestId,
      200,
    );
  },
);

export const handleGetMagicCatalog = withApiHandler<{ token: string }>(
  async (_req, ctx, requestId) => {
    const { token } = await ctx.params;
    const { customer } = await requireCustomerByMagicToken(token);

    const rows = await db
      .select()
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.shopId, customer.shopId),
          eq(catalogItems.isActive, true),
        ),
      )
      .orderBy(asc(catalogItems.canonicalName));

    const items: CatalogItemDto[] = rows.map((row) => ({
      id: row.id,
      canonicalName: row.canonicalName,
      aliases: row.aliases,
      defaultUnit: row.defaultUnit,
      unitPricePaise: row.unitPricePaise,
      isActive: row.isActive,
    }));

    return jsonWithRequestId(
      {
        ok: true,
        items,
        requestId,
      },
      requestId,
      200,
    );
  },
);
