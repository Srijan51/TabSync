import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { syncOrEnqueueCorrect } from '@/memory/sync-queue';
import {
  creditOverrides,
  customers,
  db,
  orders,
  paymentPromises,
  payments,
} from '../db';
import { NotFoundError } from '../errors';
import {
  evaluatePaymentPattern,
  formatIsoDateShort,
  type PaymentPatternResult,
} from './engine';

export interface CreditOverrideDto {
  id: string;
  orderId: string | null;
  action: string;
  riskLevelAtTime: string;
  note: string;
  createdAt: string;
}

export interface CustomerPaymentPatternBundle {
  pattern: PaymentPatternResult;
  overrides: CreditOverrideDto[];
}

export async function getPaymentPattern(
  customerId: string,
  shopId?: string,
): Promise<CustomerPaymentPatternBundle> {
  const customerRows = await db
    .select()
    .from(customers)
    .where(
      shopId
        ? and(eq(customers.id, customerId), eq(customers.shopId, shopId))
        : eq(customers.id, customerId),
    )
    .limit(1);

  const customer = customerRows[0];
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }

  const [orderRows, paymentRows, promiseRows, overrideRows] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.shopId, customer.shopId),
          eq(orders.customerId, customer.id),
        ),
      ),
    db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.shopId, customer.shopId),
          eq(payments.customerId, customer.id),
        ),
      ),
    db
      .select()
      .from(paymentPromises)
      .where(
        and(
          eq(paymentPromises.shopId, customer.shopId),
          eq(paymentPromises.customerId, customer.id),
        ),
      ),
    db
      .select()
      .from(creditOverrides)
      .where(
        and(
          eq(creditOverrides.shopId, customer.shopId),
          eq(creditOverrides.customerId, customer.id),
        ),
      )
      .orderBy(desc(creditOverrides.createdAt)),
  ]);

  const pattern = evaluatePaymentPattern({
    customerName: customer.name,
    currentBalancePaise: customer.cachedBalancePaise,
    creditLimitPaise: customer.creditLimitPaise,
    orders: orderRows,
    payments: paymentRows,
    promises: promiseRows,
  });

  const overrides: CreditOverrideDto[] = overrideRows.map((o) => ({
    id: o.id,
    orderId: o.orderId,
    action: o.action,
    riskLevelAtTime: o.riskLevelAtTime,
    note: o.note,
    createdAt: o.createdAt.toISOString(),
  }));

  return { pattern, overrides };
}

export async function getPaymentPatternsForCustomers(
  shopId: string,
  customerList: ReadonlyArray<{
    id: string;
    name: string;
    cachedBalancePaise: number;
    creditLimitPaise: number | null;
  }>,
): Promise<Map<string, PaymentPatternResult>> {
  const result = new Map<string, PaymentPatternResult>();
  if (customerList.length === 0) {
    return result;
  }

  const ids = customerList.map((c) => c.id);
  const [orderRows, paymentRows, promiseRows] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(and(eq(orders.shopId, shopId), inArray(orders.customerId, ids))),
    db
      .select()
      .from(payments)
      .where(
        and(eq(payments.shopId, shopId), inArray(payments.customerId, ids)),
      ),
    db
      .select()
      .from(paymentPromises)
      .where(
        and(
          eq(paymentPromises.shopId, shopId),
          inArray(paymentPromises.customerId, ids),
        ),
      ),
  ]);

  const ordersByCust = new Map<string, typeof orderRows>();
  for (const row of orderRows) {
    const list = ordersByCust.get(row.customerId) ?? [];
    list.push(row);
    ordersByCust.set(row.customerId, list);
  }

  const paymentsByCust = new Map<string, typeof paymentRows>();
  for (const row of paymentRows) {
    const list = paymentsByCust.get(row.customerId) ?? [];
    list.push(row);
    paymentsByCust.set(row.customerId, list);
  }

  const promisesByCust = new Map<string, typeof promiseRows>();
  for (const row of promiseRows) {
    const list = promisesByCust.get(row.customerId) ?? [];
    list.push(row);
    promisesByCust.set(row.customerId, list);
  }

  const now = new Date();
  for (const cust of customerList) {
    result.set(
      cust.id,
      evaluatePaymentPattern({
        customerName: cust.name,
        currentBalancePaise: cust.cachedBalancePaise,
        creditLimitPaise: cust.creditLimitPaise,
        orders: ordersByCust.get(cust.id) ?? [],
        payments: paymentsByCust.get(cust.id) ?? [],
        promises: promisesByCust.get(cust.id) ?? [],
        now,
      }),
    );
  }

  return result;
}

function mapComputedToStoredStatus(
  computed: 'open' | 'kept' | 'partly_kept' | 'broken' | 'rescheduled' | 'cancelled',
): 'open' | 'kept' | 'partly_kept' | 'broken' | 'rescheduled' | 'cancelled' {
  return computed;
}

export async function reconcileCustomerPromisesAndPattern(
  shopId: string,
  customerId: string,
): Promise<{ pattern: PaymentPatternResult; updatedPromises: number }> {
  const customerRows = await db
    .select({
      id: customers.id,
      name: customers.name,
      geniffySpaceId: customers.geniffySpaceId,
    })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.shopId, shopId)))
    .limit(1);

  const customer = customerRows[0];
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }

  const { pattern } = await getPaymentPattern(customerId, shopId);
  let updatedPromises = 0;

  for (const jp of pattern.judgedPromises) {
    const targetStatus = mapComputedToStoredStatus(jp.computedStatus);
    const normalizedStored =
      jp.storedStatus === 'pending'
        ? 'open'
        : jp.storedStatus === 'fulfilled'
          ? 'kept'
          : jp.storedStatus;

    if (targetStatus !== normalizedStored) {
      await db
        .update(paymentPromises)
        .set({
          status: targetStatus,
          paidAmountPaise: jp.paidAmountPaise,
          judgedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(paymentPromises.id, jp.id),
            eq(paymentPromises.shopId, shopId),
          ),
        );
      updatedPromises += 1;

      if (
        targetStatus === 'kept' ||
        targetStatus === 'partly_kept' ||
        targetStatus === 'broken' ||
        targetStatus === 'rescheduled'
      ) {
        const amountRupees = (jp.promisedAmountPaise / 100).toFixed(0);
        const paidRupees = (jp.paidAmountPaise / 100).toFixed(0);
        const statusPhrase =
          targetStatus === 'kept'
            ? `KEPT (covered ₹${amountRupees})`
            : targetStatus === 'partly_kept'
              ? `PARTLY KEPT (paid ₹${paidRupees} of ₹${amountRupees})`
              : targetStatus === 'broken'
                ? `BROKEN (₹${amountRupees} promised for ${formatIsoDateShort(jp.promisedDate)} was not paid)`
                : `RESCHEDULED`;

        await syncOrEnqueueCorrect({
          shopId,
          customerId,
          spaceId: customer.geniffySpaceId,
          input: {
            title: `Promise update for ${customer.name}`,
            externalId: `promise-${jp.id}`,
            matchQuery: `promised to pay`,
            text: `Promise status update: ${customer.name}'s promise of ₹${amountRupees} for ${jp.promisedDate} is now ${statusPhrase}.`,
          },
          markLearning: false,
        });
      }
    }
  }

  return { pattern, updatedPromises };
}

export async function runNightlyPromiseEvaluation(shopId?: string): Promise<{
  evaluatedCustomers: number;
  updatedPromises: number;
}> {
  const openRows = await db
    .select({
      shopId: paymentPromises.shopId,
      customerId: paymentPromises.customerId,
    })
    .from(paymentPromises)
    .where(
      shopId
        ? and(
            eq(paymentPromises.shopId, shopId),
            inArray(paymentPromises.status, ['open', 'pending', 'partly_kept']),
          )
        : inArray(paymentPromises.status, ['open', 'pending', 'partly_kept']),
    );

  const uniquePairs = new Map<string, { shopId: string; customerId: string }>();
  for (const row of openRows) {
    uniquePairs.set(`${row.shopId}:${row.customerId}`, row);
  }

  let updatedPromises = 0;
  for (const pair of uniquePairs.values()) {
    const res = await reconcileCustomerPromisesAndPattern(
      pair.shopId,
      pair.customerId,
    );
    updatedPromises += res.updatedPromises;
  }

  return {
    evaluatedCustomers: uniquePairs.size,
    updatedPromises,
  };
}
