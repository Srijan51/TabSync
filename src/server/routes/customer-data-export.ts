import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, gte, inArray, ne, sql } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { exportCustomerMemory } from '@/memory/operations';
import { assertSpaceBelongsToCustomer } from '@/memory/spaces';
import { syncOrEnqueueCorrect } from '@/memory/sync-queue';
import { requireCustomerByMagicToken } from '../auth/magic-link';
import {
  customerExportRequestSchema,
  customerMemoryCorrectionRequestSchema,
} from '../contracts';
import {
  customerExportEvents,
  db,
  ledgerEntries,
  orderItems,
  orderRevisions,
  orders,
  paymentPromises,
  payments,
} from '../db';
import {
  InternalError,
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  RateLimitError,
  UnauthorizedError,
  withApiHandler,
  type RouteContext,
} from '../errors';
import { env } from '../env';
import {
  buildCustomerExport,
  buildCustomerExportPreview,
  type CustomerExportInput,
} from '../customer-export/shape';

const DEMO_EXPORT_CODE = '246810';
const EXPORTS_PER_HOUR = 3;
const CODE_FAILURES_PER_WINDOW = 3;
const CODE_FAILURE_WINDOW_MS = 5 * 60 * 1000;

function expectedExportCode(): string {
  if (env.CUSTOMER_EXPORT_CONFIRMATION_CODE) {
    return env.CUSTOMER_EXPORT_CONFIRMATION_CODE;
  }
  if (env.NODE_ENV !== 'production') {
    return DEMO_EXPORT_CODE;
  }
  throw new InternalError(
    'Data downloads are not configured for this application.',
  );
}

function confirmationCodeMatches(
  providedCode: string,
  expectedCode: string,
): boolean {
  const provided = Buffer.from(providedCode, 'utf8');
  const expected = Buffer.from(expectedCode, 'utf8');
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}

async function loadCustomerExportData(
  customer: Awaited<ReturnType<typeof requireCustomerByMagicToken>>['customer'],
  shopName: string,
): Promise<CustomerExportInput> {
  const [orderRows, paymentRows, promiseRows, ledgerRows] = await Promise.all([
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
      .orderBy(orders.createdAt),
    db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.shopId, customer.shopId),
          eq(payments.customerId, customer.id),
        ),
      )
      .orderBy(payments.recordedAt),
    db
      .select()
      .from(paymentPromises)
      .where(
        and(
          eq(paymentPromises.shopId, customer.shopId),
          eq(paymentPromises.customerId, customer.id),
        ),
      )
      .orderBy(paymentPromises.createdAt),
    db
      .select()
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.shopId, customer.shopId),
          eq(ledgerEntries.customerId, customer.id),
        ),
      )
      .orderBy(ledgerEntries.createdAt),
  ]);

  const orderIds = orderRows.map((order) => order.id);
  const [itemRows, revisionRows] =
    orderIds.length > 0
      ? await Promise.all([
          db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
          db
            .select()
            .from(orderRevisions)
            .where(inArray(orderRevisions.orderId, orderIds))
            .orderBy(orderRevisions.createdAt),
        ])
      : [[], []];

  const itemsByOrder = new Map<string, typeof itemRows>();
  for (const item of itemRows) {
    const orderItemsForId = itemsByOrder.get(item.orderId) ?? [];
    orderItemsForId.push(item);
    itemsByOrder.set(item.orderId, orderItemsForId);
  }
  const revisionsByOrder = new Map<string, typeof revisionRows>();
  for (const revision of revisionRows) {
    const orderRevisionsForId =
      revisionsByOrder.get(revision.orderId) ?? [];
    orderRevisionsForId.push(revision);
    revisionsByOrder.set(revision.orderId, orderRevisionsForId);
  }

  const balanceRows = await db
    .select({
      balancePaise: sql<number>`COALESCE(SUM(${ledgerEntries.deltaPaise}), 0)::int`,
    })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.shopId, customer.shopId),
        eq(ledgerEntries.customerId, customer.id),
      ),
    );
  const balancePaise = balanceRows[0]?.balancePaise ?? 0;
  const learningInProgress =
    customer.memoryLearningUntil !== null &&
    customer.memoryLearningUntil.getTime() > Date.now();

  const memory = await exportCustomerMemory(
    customer.geniffySpaceId,
    learningInProgress,
  );

  return {
    shopName,
    customer: {
      name: customer.name,
      phone: customer.phone,
      preferredLanguage: customer.preferredLanguage,
      createdAt: customer.createdAt,
    },
    balancePaise,
    orders: orderRows.map((order) => ({
      id: order.id,
      status: order.status,
      totalPaise: order.totalPaise,
      rawInputText: order.rawInputText,
      confirmedAt: order.confirmedAt,
      deliveredAt: order.deliveredAt,
      cancelledAt: order.cancelledAt,
      createdAt: order.createdAt,
      items: (itemsByOrder.get(order.id) ?? []).map((item) => ({
        itemName: item.itemName,
        quantity: item.quantity,
        unit: item.unit,
        unitPricePaise: item.unitPricePaise,
        lineTotalPaise: item.lineTotalPaise,
      })),
      revisions: (revisionsByOrder.get(order.id) ?? []).map((revision) => ({
        previousTotalPaise: revision.previousTotalPaise,
        newTotalPaise: revision.newTotalPaise,
        previousItemsSnapshot: revision.previousItemsSnapshot,
        createdAt: revision.createdAt,
      })),
    })),
    payments: paymentRows.map((payment) => ({
      id: payment.id,
      orderId: payment.orderId,
      amountPaise: payment.amountPaise,
      method: payment.method,
      note: payment.note,
      isUndone: payment.isUndone,
      undoneAt: payment.undoneAt,
      recordedAt: payment.recordedAt,
    })),
    promises: promiseRows.map((promise) => ({
      promisedAmountPaise: promise.promisedAmountPaise,
      paidAmountPaise: promise.paidAmountPaise,
      promisedDate: promise.promisedDate,
      status: promise.status,
      rescheduleCount: promise.rescheduleCount,
      createdAt: promise.createdAt,
    })),
    ledgerEntries: ledgerRows.map((entry) => ({
      entryType: entry.entryType,
      deltaPaise: entry.deltaPaise,
      createdAt: entry.createdAt,
    })),
    memory,
  };
}

type ExportDecision =
  | 'allowed'
  | 'invalid_code'
  | 'verification_limited'
  | 'export_limited'
  | 'customer_missing';

async function verifyAndReserveExport(params: {
  shopId: string;
  customerId: string;
  code: string;
  expectedCode: string;
}): Promise<ExportDecision> {
  return db.transaction(async (tx) => {
    const locked = await tx.execute(
      sql`SELECT id FROM customers WHERE id = ${params.customerId} AND shop_id = ${params.shopId} FOR UPDATE`,
    );
    if (locked.length === 0) {
      return 'customer_missing';
    }

    const now = new Date();
    const [lastVerification] = await tx
      .select({ createdAt: customerExportEvents.createdAt })
      .from(customerExportEvents)
      .where(
        and(
          eq(customerExportEvents.customerId, params.customerId),
          eq(customerExportEvents.event, 'code_verified'),
        ),
      )
      .orderBy(desc(customerExportEvents.createdAt))
      .limit(1);
    const retryWindowStart = new Date(
      now.getTime() - CODE_FAILURE_WINDOW_MS,
    );
    const failureStart =
      lastVerification && lastVerification.createdAt > retryWindowStart
        ? lastVerification.createdAt
        : retryWindowStart;
    const [failureCountRow] = await tx
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(customerExportEvents)
      .where(
        and(
          eq(customerExportEvents.customerId, params.customerId),
          eq(customerExportEvents.event, 'code_failed'),
          gt(customerExportEvents.createdAt, failureStart),
        ),
      );
    const failures = failureCountRow?.count ?? 0;
    if (failures >= CODE_FAILURES_PER_WINDOW) {
      return 'verification_limited';
    }

    if (!confirmationCodeMatches(params.code, params.expectedCode)) {
      await tx.insert(customerExportEvents).values({
        shopId: params.shopId,
        customerId: params.customerId,
        event: 'code_failed',
      });
      return failures + 1 >= CODE_FAILURES_PER_WINDOW
        ? 'verification_limited'
        : 'invalid_code';
    }

    const hourStart = new Date(now.getTime() - 60 * 60 * 1000);
    const [exportCountRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(customerExportEvents)
      .where(
        and(
          eq(customerExportEvents.customerId, params.customerId),
          eq(customerExportEvents.event, 'export_started'),
          gte(customerExportEvents.createdAt, hourStart),
        ),
      );
    if ((exportCountRow?.count ?? 0) >= EXPORTS_PER_HOUR) {
      return 'export_limited';
    }

    await tx.insert(customerExportEvents).values([
      {
        shopId: params.shopId,
        customerId: params.customerId,
        event: 'code_verified',
      },
      {
        shopId: params.shopId,
        customerId: params.customerId,
        event: 'export_started',
      },
    ]);
    return 'allowed';
  });
}

function handleDecision(decision: ExportDecision): void {
  if (decision === 'customer_missing') {
    throw new NotFoundError('Customer not found.');
  }
  if (decision === 'invalid_code') {
    throw new UnauthorizedError('That code did not match. Please try again.');
  }
  if (decision === 'verification_limited') {
    throw new RateLimitError(
      'Too many incorrect attempts. Please wait a few minutes and try again.',
    );
  }
  if (decision === 'export_limited') {
    throw new RateLimitError(
      "You've downloaded a few times already. Try again later.",
    );
  }
}

const handlePreview = withApiHandler<{ token: string }>(
  async (_req, ctx, requestId) => {
    const { token } = await ctx.params;
    const { customer, shopName } = await requireCustomerByMagicToken(token);
    assertSpaceBelongsToCustomer(
      customer.geniffySpaceId,
      customer.shopId,
      customer.id,
    );
    const data = await loadCustomerExportData(customer, shopName);
    const preview = buildCustomerExportPreview({
      customerName: customer.name,
      balancePaise: data.balancePaise,
      orders: data.orders,
      payments: data.payments,
      promises: data.promises,
      memory: data.memory,
    });
    const response = jsonWithRequestId(
      {
        ok: true,
        ...preview,
        memoryLearningInProgress:
          customer.memoryLearningUntil !== null &&
          customer.memoryLearningUntil.getTime() > Date.now(),
        largeExport: preview.largeExport,
        memoryHistoryIncomplete: preview.memoryHistoryIncomplete,
        requestId,
      },
      requestId,
    );
    response.headers.set('Cache-Control', 'no-store, private');
    return response;
  },
);

const handleDownload = withApiHandler<{ token: string }>(
  async (req, ctx, requestId) => {
    const { token } = await ctx.params;
    const { customer, shopName } = await requireCustomerByMagicToken(token);
    const { code } = await parseJsonBody(req, customerExportRequestSchema);
    const decision = await verifyAndReserveExport({
      shopId: customer.shopId,
      customerId: customer.id,
      code,
      expectedCode: expectedExportCode(),
    });
    handleDecision(decision);
    assertSpaceBelongsToCustomer(
      customer.geniffySpaceId,
      customer.shopId,
      customer.id,
    );

    const data = await loadCustomerExportData(customer, shopName);
    const exported = buildCustomerExport(data);
    await db.insert(customerExportEvents).values({
      shopId: customer.shopId,
      customerId: customer.id,
      event: 'exported',
      format: 'json',
    });

    const dateForFile = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    return new NextResponse(JSON.stringify(exported, null, 2), {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, private',
        'Content-Disposition': `attachment; filename="my-data-${dateForFile}.json"`,
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'X-Request-ID': requestId,
      },
    });
  },
);

const handleCorrectMemory = withApiHandler<{ token: string }>(
  async (req, ctx, requestId) => {
    const { token } = await ctx.params;
    const { customer } = await requireCustomerByMagicToken(token);
    const { memoryId, correctionText } = await parseJsonBody(
      req,
      customerMemoryCorrectionRequestSchema,
    );
    assertSpaceBelongsToCustomer(
      customer.geniffySpaceId,
      customer.shopId,
      customer.id,
    );
    const memory = await exportCustomerMemory(
      customer.geniffySpaceId,
      false,
    );
    if (
      memory.status === 'unavailable' ||
      !memory.notes.some((note) => note.memoryId === memoryId)
    ) {
      throw new NotFoundError(
        'That memory note is unavailable. Refresh the page and try again.',
      );
    }

    const result = await syncOrEnqueueCorrect({
      shopId: customer.shopId,
      customerId: customer.id,
      spaceId: customer.geniffySpaceId,
      input: {
        targetMemoryId: memoryId,
        title: `Customer correction for ${customer.name}`,
        text: correctionText,
      },
      markLearning: true,
    });
    const response = jsonWithRequestId(
      {
        ok: true,
        memorySyncStatus: result.memorySyncStatus,
        memoryLearningUntil: result.memoryLearningUntil?.toISOString() ?? null,
        requestId,
      },
      requestId,
    );
    response.headers.set('Cache-Control', 'no-store, private');
    return response;
  },
);

function setNoStore(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'no-store, private');
  return response;
}

export async function handleGetCustomerExportPreview(
  req: NextRequest,
  ctx: RouteContext<{ token: string }>,
): Promise<NextResponse> {
  return setNoStore(await handlePreview(req, ctx));
}

export async function handleDownloadCustomerExport(
  req: NextRequest,
  ctx: RouteContext<{ token: string }>,
): Promise<NextResponse> {
  return setNoStore(await handleDownload(req, ctx));
}

export async function handleCorrectCustomerMemory(
  req: NextRequest,
  ctx: RouteContext<{ token: string }>,
): Promise<NextResponse> {
  return setNoStore(await handleCorrectMemory(req, ctx));
}
