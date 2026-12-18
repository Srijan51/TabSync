import 'server-only';
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { checkMemoryHealth } from '@/memory/client';
import { requireOwnerSession } from '../auth/owner-session';
import type {
  OrderItemDto,
  TodayCollectionDto,
  TodayDashboardResponse,
  TodayDeliveryDto,
} from '../contracts';
import {
  customers,
  db,
  memorySyncQueue,
  orderItems,
  orders,
  paymentPromises,
} from '../db';
import { jsonWithRequestId, withApiHandler } from '../errors';

function getTodayKolkataIsoDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const handleGetOwnerToday = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const todayIso = getTodayKolkataIsoDate();

    const [
      confirmedOrders,
      dueCustomers,
      pendingPromises,
      pendingSyncRows,
      memoryHealth,
    ] = await Promise.all([
      db
        .select({
          orderId: orders.id,
          customerId: orders.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          totalPaise: orders.totalPaise,
          confirmedAt: orders.confirmedAt,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .innerJoin(customers, eq(orders.customerId, customers.id))
        .where(
          and(
            eq(orders.shopId, session.shopId),
            eq(orders.status, 'confirmed'),
          ),
        )
        .orderBy(asc(orders.confirmedAt), asc(orders.createdAt)),
      db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.shopId, session.shopId),
            gt(customers.cachedBalancePaise, 0),
          ),
        )
        .orderBy(desc(customers.cachedBalancePaise), asc(customers.name)),
      db
        .select()
        .from(paymentPromises)
        .where(
          and(
            eq(paymentPromises.shopId, session.shopId),
            eq(paymentPromises.status, 'pending'),
          ),
        )
        .orderBy(asc(paymentPromises.promisedDate), asc(paymentPromises.createdAt)),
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

    const orderIds = confirmedOrders.map((o) => o.orderId);
    const itemsByOrder = new Map<string, OrderItemDto[]>();
    if (orderIds.length > 0) {
      const itemRows = await db
        .select()
        .from(orderItems)
        .where(inArray(orderItems.orderId, orderIds));

      for (const row of itemRows) {
        const list = itemsByOrder.get(row.orderId) ?? [];
        list.push({
          id: row.id,
          catalogItemId: row.catalogItemId,
          itemName: row.itemName,
          quantity: Number(row.quantity),
          unit: row.unit,
          unitPricePaise: row.unitPricePaise,
          lineTotalPaise: row.lineTotalPaise,
          isUnpriced: row.isUnpriced,
        });
        itemsByOrder.set(row.orderId, list);
      }
    }

    const deliveries: TodayDeliveryDto[] = confirmedOrders.map((row) => ({
      orderId: row.orderId,
      customerId: row.customerId,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      totalPaise: row.totalPaise,
      confirmedAt: (row.confirmedAt ?? row.createdAt).toISOString(),
      items: itemsByOrder.get(row.orderId) ?? [],
    }));

    const earliestPromiseByCustomer = new Map<
      string,
      typeof paymentPromises.$inferSelect
    >();
    for (const promise of pendingPromises) {
      if (!earliestPromiseByCustomer.has(promise.customerId)) {
        earliestPromiseByCustomer.set(promise.customerId, promise);
      }
    }

    const overduePromises: TodayCollectionDto[] = [];
    const dueTodayPromises: TodayCollectionDto[] = [];
    const otherDues: TodayCollectionDto[] = [];

    for (const cust of dueCustomers) {
      const promise = earliestPromiseByCustomer.get(cust.id) ?? null;
      const entry: TodayCollectionDto = {
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        balancePaise: cust.cachedBalancePaise,
        preferredLanguage: cust.preferredLanguage,
        promiseId: promise?.id ?? null,
        promisedAmountPaise: promise?.promisedAmountPaise ?? null,
        promisedDate: promise?.promisedDate ?? null,
      };

      if (promise && promise.promisedDate < todayIso) {
        overduePromises.push(entry);
      } else if (promise && promise.promisedDate === todayIso) {
        dueTodayPromises.push(entry);
      } else {
        otherDues.push(entry);
      }
    }

    overduePromises.sort((a, b) => {
      const dateCmp = (a.promisedDate ?? '').localeCompare(b.promisedDate ?? '');
      return dateCmp !== 0 ? dateCmp : b.balancePaise - a.balancePaise;
    });

    const payload: TodayDashboardResponse = {
      ok: true,
      deliveries,
      collections: {
        overduePromises,
        dueTodayPromises,
        otherDues,
      },
      memoryBanner: {
        memoryOnline: memoryHealth === 'online',
        pendingSyncCount: pendingSyncRows[0]?.count ?? 0,
      },
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);
