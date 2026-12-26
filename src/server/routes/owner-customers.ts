import 'server-only';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { briefingForCustomer, forgetCustomerSpace } from '@/memory/operations';
import { isMemoryConfigured } from '@/memory/client';
import { assertSpaceBelongsToCustomer } from '@/memory/spaces';
import { syncOrEnqueueAdd } from '@/memory/sync-queue';
import {
  buildMagicLinkUrl,
  encryptMagicToken,
  generateMagicToken,
  hashMagicToken,
  resolveRequestBaseUrl,
  safeBuildMagicLinkUrlFromEncrypted,
} from '../auth/magic-link';
import { requireOwnerSession } from '../auth/owner-session';
import {
  createCustomerRequestSchema,
  creditOverrideRequestSchema,
  deleteCustomerRequestSchema,
  reminderRequestSchema,
  updateCreditLimitRequestSchema,
  type CustomerDetailResponse,
  type CustomerSummaryDto,
  type LedgerEntryDto,
  type OrderDto,
  type OrderItemDto,
  type PaymentDto,
  type PaymentPromiseDto,
  type ReminderResponse,
} from '../contracts';
import {
  creditOverrides,
  customers,
  db,
  ledgerEntries,
  orderItems,
  orders,
  paymentPromises,
  payments,
} from '../db';
import {
  clearCustomerClarificationState,
  getOrderSourceNote,
} from '../orders/clarification-store';
import { createCustomerWithOpeningBalance } from '../db/ledger';
import {
  ConflictError,
  ForbiddenError,
  jsonWithRequestId,
  MemoryOfflineError,
  NotFoundError,
  parseJsonBody,
  ValidationError,
  withApiHandler,
  ZeroDueBlockedError,
} from '../errors';
import { draftPaymentReminder } from '../llm/reminder-drafter';
import { getPaymentPattern } from '../payment-pattern/service';

const uuidSchema = z.string().uuid('Invalid customer ID format.');

function parseCustomerId(rawId: string | undefined): string {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new ValidationError('Invalid customer ID format.');
  }
  return parsed.data;
}

function toCustomerSummaryDto(
  row: typeof customers.$inferSelect,
  opts: {
    pendingDeliveriesCount: number;
    nextPromiseDate: string | null;
    magicLinkUrl: string;
  },
): CustomerSummaryDto {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    openingBalancePaise: row.openingBalancePaise,
    balancePaise: row.cachedBalancePaise,
    creditLimitPaise: row.creditLimitPaise ?? null,
    preferredLanguage: row.preferredLanguage,
    quickNote: row.quickNote,
    memoryLearningUntil: row.memoryLearningUntil
      ? row.memoryLearningUntil.toISOString()
      : null,
    pendingDeliveriesCount: opts.pendingDeliveriesCount,
    nextPromiseDate: opts.nextPromiseDate,
    magicLinkUrl: opts.magicLinkUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

export const handleCreateOwnerCustomer = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const input = await parseJsonBody(req, createCustomerRequestSchema);

    const existingPhone = await db
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.shopId, session.shopId),
          eq(customers.phone, input.phone.trim()),
        ),
      )
      .limit(1);

    if (existingPhone[0]) {
      throw new ConflictError('A customer with this phone number already exists.');
    }

    const rawToken = generateMagicToken();
    const magicTokenHash = hashMagicToken(rawToken);
    const magicTokenEncrypted = encryptMagicToken(rawToken);
    const baseUrl = resolveRequestBaseUrl(req);
    const magicLinkUrl = buildMagicLinkUrl(rawToken, baseUrl);

    const customer = await createCustomerWithOpeningBalance({
      shopId: session.shopId,
      name: input.name,
      phone: input.phone,
      magicTokenHash,
      magicTokenEncrypted,
      openingBalancePaise: input.openingBalancePaise,
      preferredLanguage: input.preferredLanguage,
      quickNote: input.quickNote,
    });

    let memorySyncStatus: 'pending' | 'synced' | 'failed' = 'synced';
    const noteParts: string[] = [];
    if (input.quickNote?.trim()) {
      noteParts.push(`Customer quick note: ${input.quickNote.trim()}`);
    }
    if (input.openingBalancePaise !== 0) {
      noteParts.push(
        `Carried over opening balance from paper diary: ₹${(input.openingBalancePaise / 100).toFixed(2)}.`,
      );
    }

    if (noteParts.length > 0) {
      const syncRes = await syncOrEnqueueAdd({
        shopId: session.shopId,
        customerId: customer.id,
        spaceId: customer.geniffySpaceId,
        input: {
          title: `Onboarding note for ${customer.name}`,
          text: `${customer.name} (preferred language: ${customer.preferredLanguage}). ${noteParts.join(' ')}`,
          externalId: `onboarding-${customer.id}`,
          labels: { kind: 'onboarding' },
        },
        markLearning: Boolean(input.quickNote?.trim()),
      });
      memorySyncStatus = syncRes.memorySyncStatus;
      if (syncRes.memoryLearningUntil) {
        customer.memoryLearningUntil = syncRes.memoryLearningUntil;
      }
    }

    const dto = toCustomerSummaryDto(customer, {
      pendingDeliveriesCount: 0,
      nextPromiseDate: null,
      magicLinkUrl,
    });

    return jsonWithRequestId(
      {
        ok: true,
        customer: dto,
        magicLinkUrl,
        memorySyncStatus,
        requestId,
      },
      requestId,
      201,
    );
  },
);

export const handleListOwnerCustomers = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const search = req.nextUrl.searchParams.get('search')?.trim() ?? '';

    const whereClause = search
      ? and(
          eq(customers.shopId, session.shopId),
          or(
            ilike(customers.name, `%${search}%`),
            ilike(customers.phone, `%${search}%`),
          ),
        )
      : eq(customers.shopId, session.shopId);

    const rows = await db
      .select()
      .from(customers)
      .where(whereClause)
      .orderBy(desc(customers.cachedBalancePaise), asc(customers.name));

    const customerIds = rows.map((r) => r.id);
    const deliveryCounts = new Map<string, number>();
    const nextPromises = new Map<string, string>();

    if (customerIds.length > 0) {
      const deliveryRows = await db
        .select({
          customerId: orders.customerId,
          count: sql<number>`count(*)::int`,
        })
        .from(orders)
        .where(
          and(
            eq(orders.shopId, session.shopId),
            eq(orders.status, 'confirmed'),
            inArray(orders.customerId, customerIds),
          ),
        )
        .groupBy(orders.customerId);

      for (const row of deliveryRows) {
        deliveryCounts.set(row.customerId, row.count);
      }

      const promiseRows = await db
        .select({
          customerId: paymentPromises.customerId,
          nextDate: sql<string>`MIN(${paymentPromises.promisedDate})::text`,
        })
        .from(paymentPromises)
        .where(
          and(
            eq(paymentPromises.shopId, session.shopId),
            eq(paymentPromises.status, 'pending'),
            inArray(paymentPromises.customerId, customerIds),
          ),
        )
        .groupBy(paymentPromises.customerId);

      for (const row of promiseRows) {
        if (row.nextDate) {
          nextPromises.set(row.customerId, row.nextDate);
        }
      }
    }

    const baseUrl = resolveRequestBaseUrl(req);
    const list: CustomerSummaryDto[] = rows.map((row) =>
      toCustomerSummaryDto(row, {
        pendingDeliveriesCount: deliveryCounts.get(row.id) ?? 0,
        nextPromiseDate: nextPromises.get(row.id) ?? null,
        magicLinkUrl: safeBuildMagicLinkUrlFromEncrypted(
          row.magicTokenEncrypted,
          baseUrl,
        ),
      }),
    );

    return jsonWithRequestId(
      {
        ok: true,
        customers: list,
        requestId,
      },
      requestId,
      200,
    );
  },
);

export const handleGetOwnerCustomerDetail = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawId } = await ctx.params;
  const customerId = parseCustomerId(rawId);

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

  const [orderRows, paymentRows, promiseRows, ledgerRows] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(
        and(eq(orders.shopId, session.shopId), eq(orders.customerId, customerId)),
      )
      .orderBy(desc(orders.createdAt)),
    db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.shopId, session.shopId),
          eq(payments.customerId, customerId),
        ),
      )
      .orderBy(desc(payments.recordedAt)),
    db
      .select()
      .from(paymentPromises)
      .where(
        and(
          eq(paymentPromises.shopId, session.shopId),
          eq(paymentPromises.customerId, customerId),
        ),
      )
      .orderBy(desc(paymentPromises.promisedDate), desc(paymentPromises.createdAt)),
    db
      .select()
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.shopId, session.shopId),
          eq(ledgerEntries.customerId, customerId),
        ),
      )
      .orderBy(desc(ledgerEntries.createdAt)),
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

  const pendingDeliveriesCount = orderRows.filter(
    (o) => o.status === 'confirmed',
  ).length;
  const pendingPromiseDates = promiseRows
    .filter((p) => p.status === 'open' || p.status === 'pending')
    .map((p) => p.promisedDate)
    .sort();

  const orderDtos: OrderDto[] = orderRows.map((o) => ({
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

  const paymentDtos: PaymentDto[] = paymentRows.map((p) => ({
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

  const promiseDtos: PaymentPromiseDto[] = promiseRows.map((p) => ({
    id: p.id,
    promisedAmountPaise: p.promisedAmountPaise,
    paidAmountPaise: p.paidAmountPaise,
    promisedDate: p.promisedDate,
    status: p.status,
    rescheduleCount: p.rescheduleCount,
    note: p.note,
    createdAt: p.createdAt.toISOString(),
  }));

  const ledgerDtos: LedgerEntryDto[] = ledgerRows.map((l) => ({
    id: l.id,
    entryType: l.entryType,
    referenceId: l.referenceId,
    deltaPaise: l.deltaPaise,
    note: l.note,
    createdAt: l.createdAt.toISOString(),
  }));

  const baseUrl = resolveRequestBaseUrl(req);
  const customerDto = toCustomerSummaryDto(customer, {
    pendingDeliveriesCount,
    nextPromiseDate: pendingPromiseDates[0] ?? null,
    magicLinkUrl: safeBuildMagicLinkUrlFromEncrypted(
      customer.magicTokenEncrypted,
      baseUrl,
    ),
  });

  const { pattern: paymentPattern, overrides } = await getPaymentPattern(
    customerId,
    session.shopId,
  );

  const payload: CustomerDetailResponse = {
    ok: true,
    customer: customerDto,
    orders: orderDtos,
    payments: paymentDtos,
    promises: promiseDtos,
    ledger: ledgerDtos,
    paymentPattern,
    overrides,
    memoryLearningUntil: customerDto.memoryLearningUntil,
    requestId,
  };

  return jsonWithRequestId(payload, requestId, 200);
});

export const handleDeleteOwnerCustomer = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawId } = await ctx.params;
  const customerId = parseCustomerId(rawId);
  const input = await parseJsonBody(req, deleteCustomerRequestSchema);

  const [customer] = await db
    .select()
    .from(customers)
    .where(
      and(eq(customers.id, customerId), eq(customers.shopId, session.shopId)),
    )
    .limit(1);
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }
  if (input.customerName !== customer.name) {
    throw new ForbiddenError(
      'The confirmation name does not match this customer.',
    );
  }

  assertSpaceBelongsToCustomer(
    customer.geniffySpaceId,
    session.shopId,
    customer.id,
  );
  if (!isMemoryConfigured()) {
    throw new MemoryOfflineError(
      'Configure customer memory before deleting this account so its saved memory can also be erased.',
    );
  }
  const memoryResult = await forgetCustomerSpace(customer.geniffySpaceId);
  if (!memoryResult.ok) {
    throw new MemoryOfflineError(
      'Could not erase this customer’s saved memory. No account records were deleted; retry when memory is available.',
    );
  }

  const deletedOrderIds = await db.transaction(async (tx) => {
    const locked = await tx.execute(
      sql`SELECT id FROM customers WHERE id = ${customer.id} AND shop_id = ${session.shopId} FOR UPDATE`,
    );
    if (locked.length === 0) {
      throw new NotFoundError('Customer not found.');
    }

    const customerOrders = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.customerId, customer.id),
          eq(orders.shopId, session.shopId),
        ),
      );
    const orderIds = customerOrders.map((order) => order.id);

    await tx
      .delete(payments)
      .where(
        and(
          eq(payments.customerId, customer.id),
          eq(payments.shopId, session.shopId),
        ),
      );
    await tx
      .delete(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.customerId, customer.id),
          eq(ledgerEntries.shopId, session.shopId),
        ),
      );
    await tx
      .delete(orders)
      .where(
        and(
          eq(orders.customerId, customer.id),
          eq(orders.shopId, session.shopId),
        ),
      );

    const deleted = await tx
      .delete(customers)
      .where(
        and(
          eq(customers.id, customer.id),
          eq(customers.shopId, session.shopId),
        ),
      )
      .returning({ id: customers.id });
    if (!deleted[0]) {
      throw new NotFoundError('Customer not found.');
    }
    return orderIds;
  });

  clearCustomerClarificationState(session.shopId, customer.id, deletedOrderIds);

  return jsonWithRequestId(
    {
      ok: true,
      deleted: true,
      message: 'Customer and all associated shop records were deleted.',
      requestId,
    },
    requestId,
    200,
  );
});

export const handleDraftCustomerReminder = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawId } = await ctx.params;
  const customerId = parseCustomerId(rawId);

  let bodyLanguage: 'en' | 'bn' | 'banglish' | undefined;
  const rawBody = await req.text();
  if (rawBody.trim().length > 0) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      throw new ValidationError('Invalid JSON request body.');
    }
    const parsed = reminderRequestSchema.parse(parsedJson);
    bodyLanguage = parsed.language;
  }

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

  if (customer.cachedBalancePaise <= 0) {
    throw new ZeroDueBlockedError(
      'Cannot draft a payment reminder when pending due is zero.',
    );
  }

  const pendingPromises = await db
    .select({ promisedDate: paymentPromises.promisedDate })
    .from(paymentPromises)
    .where(
      and(
        eq(paymentPromises.shopId, session.shopId),
        eq(paymentPromises.customerId, customerId),
        inArray(paymentPromises.status, ['open', 'pending', 'partly_kept']),
      ),
    )
    .orderBy(asc(paymentPromises.promisedDate))
    .limit(1);

  const [{ pattern }, briefingRes] = await Promise.all([
    getPaymentPattern(customerId, session.shopId),
    briefingForCustomer(
      customer.geniffySpaceId,
      `Payment reminder for ${customer.name} due ₹${(customer.cachedBalancePaise / 100).toFixed(0)}`,
    ),
  ]);

  const reminder = await draftPaymentReminder({
    customerName: customer.name,
    shopName: session.shopName,
    amountPaise: customer.cachedBalancePaise,
    language: bodyLanguage ?? customer.preferredLanguage,
    promisedDate: pendingPromises[0]?.promisedDate ?? null,
    tone: pattern.reminderTone,
    missedPromises: pattern.missedPromiseDetails,
    memoryBriefing:
      !briefingRes.offline && briefingRes.hasMemory
        ? briefingRes.rawText
        : null,
  });

  const payload: ReminderResponse = {
    ok: true,
    reminderText: reminder.reminderText,
    amountPaise: reminder.amountPaise,
    language: reminder.language,
    requestId,
  };

  return jsonWithRequestId(payload, requestId, 200);
});

export const handleCreateCreditOverride = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawId } = await ctx.params;
  const customerId = parseCustomerId(rawId);
  const input = await parseJsonBody(req, creditOverrideRequestSchema);

  const { pattern } = await getPaymentPattern(customerId, session.shopId);

  const inserted = await db
    .insert(creditOverrides)
    .values({
      shopId: session.shopId,
      customerId,
      orderId: input.orderId ?? null,
      action: input.orderId ? 'approved_order' : 'dismissed_warning',
      riskLevelAtTime: pattern.level,
      note: input.note.trim(),
    })
    .returning();

  const row = inserted[0]!;
  return jsonWithRequestId(
    {
      ok: true,
      override: {
        id: row.id,
        orderId: row.orderId,
        action: row.action,
        riskLevelAtTime: row.riskLevelAtTime,
        note: row.note,
        createdAt: row.createdAt.toISOString(),
      },
      requestId,
    },
    requestId,
    201,
  );
});

export const handleUpdateCreditLimit = withApiHandler<{
  customerId: string;
}>(async (req, ctx, requestId) => {
  const session = await requireOwnerSession(req);
  const { customerId: rawId } = await ctx.params;
  const customerId = parseCustomerId(rawId);
  const input = await parseJsonBody(req, updateCreditLimitRequestSchema);

  const updated = await db
    .update(customers)
    .set({
      creditLimitPaise: input.creditLimitPaise,
      updatedAt: new Date(),
    })
    .where(
      and(eq(customers.id, customerId), eq(customers.shopId, session.shopId)),
    )
    .returning({ id: customers.id, creditLimitPaise: customers.creditLimitPaise });

  if (!updated[0]) {
    throw new NotFoundError('Customer not found.');
  }

  const { pattern } = await getPaymentPattern(customerId, session.shopId);

  return jsonWithRequestId(
    {
      ok: true,
      creditLimitPaise: updated[0].creditLimitPaise,
      paymentPattern: pattern,
      requestId,
    },
    requestId,
    200,
  );
});
