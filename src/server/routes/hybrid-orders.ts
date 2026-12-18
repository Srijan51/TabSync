import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { briefingForCustomer } from '@/memory/operations';
import { assertSpaceBelongsToCustomer } from '@/memory/spaces';
import { syncOrEnqueueAdd } from '@/memory/sync-queue';
import {
  findCustomerByMagicToken,
  resolveHybridActor,
} from '../auth/magic-link';
import { requireOwnerSession } from '../auth/owner-session';
import {
  confirmOrderRequestSchema,
  draftOrderRequestSchema,
  type CatalogItemDto,
  type ConfirmOrderResponse,
  type DraftOrderResponse,
  type OrderItemDto,
} from '../contracts';
import { catalogItems, customers, db, orderItems, orders } from '../db';
import {
  confirmOrderInLedger,
  formatQuantityDecimal,
} from '../db/ledger';
import {
  ForbiddenError,
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  UnauthorizedError,
  ValidationError,
  withApiHandler,
} from '../errors';
import { parseMultilingualOrder } from '../llm/order-parser';

const uuidSchema = z.string().uuid('Invalid order ID format.');

function parseOrderId(rawId: string | undefined): string {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new ValidationError('Invalid order ID format.');
  }
  return parsed.data;
}

export const handleDraftOrder = withApiHandler(
  async (req, _ctx, requestId) => {
    const input = await parseJsonBody(req, draftOrderRequestSchema);
    const actor = await resolveHybridActor(req, input.customerId);

    assertSpaceBelongsToCustomer(
      actor.customer.geniffySpaceId,
      actor.shopId,
      actor.customerId,
    );

    const effectiveSource =
      actor.kind === 'customer' ? 'customer_magic_link' : input.source;

    const [memoryBriefing, catalogRows] = await Promise.all([
      briefingForCustomer(actor.customer.geniffySpaceId, input.rawInputText),
      db
        .select()
        .from(catalogItems)
        .where(
          and(
            eq(catalogItems.shopId, actor.shopId),
            eq(catalogItems.isActive, true),
          ),
        ),
    ]);

    const catalogDtos: CatalogItemDto[] = catalogRows.map((c) => ({
      id: c.id,
      canonicalName: c.canonicalName,
      aliases: c.aliases,
      defaultUnit: c.defaultUnit,
      unitPricePaise: c.unitPricePaise,
      isActive: c.isActive,
    }));

    const parsed = await parseMultilingualOrder({
      rawInputText: input.rawInputText,
      catalog: catalogDtos,
      memoryBriefing,
    });

    const persisted = await db.transaction(async (tx) => {
      const insertedOrders = await tx
        .insert(orders)
        .values({
          shopId: actor.shopId,
          customerId: actor.customerId,
          source: effectiveSource,
          status: 'draft',
          rawInputText: input.rawInputText,
          draftedFromMemory: parsed.draftedFromMemory,
          totalPaise: parsed.orderTotalPaise,
        })
        .returning();

      const draftOrder = insertedOrders[0];
      if (!draftOrder) {
        throw new Error('Failed to create draft order.');
      }

      let itemDtos: OrderItemDto[] = [];
      if (parsed.items.length > 0) {
        const insertedItems = await tx
          .insert(orderItems)
          .values(
            parsed.items.map((item) => ({
              orderId: draftOrder.id,
              catalogItemId: item.catalogItemId,
              itemName: item.itemName,
              quantity: formatQuantityDecimal(item.quantity),
              unit: item.unit,
              unitPricePaise: item.unitPricePaise,
              lineTotalPaise: item.lineTotalPaise,
              isUnpriced: item.isUnpriced,
            })),
          )
          .returning();

        itemDtos = insertedItems.map((row, idx) => ({
          id: row.id,
          catalogItemId: row.catalogItemId,
          itemName: row.itemName,
          quantity: Number(row.quantity),
          unit: row.unit,
          unitPricePaise: row.unitPricePaise,
          lineTotalPaise: row.lineTotalPaise,
          isUnpriced: row.isUnpriced,
          ...(parsed.items[idx]?.ambiguityNote
            ? { ambiguityNote: parsed.items[idx]?.ambiguityNote }
            : {}),
        }));
      }

      return { draftOrder, itemDtos };
    });

    const canConfirm =
      persisted.itemDtos.length > 0 &&
      persisted.itemDtos.every(
        (item) => !item.isUnpriced && item.unitPricePaise > 0,
      );

    const currentBalancePaise = actor.customer.cachedBalancePaise;
    const projectedBalancePaise = currentBalancePaise + parsed.orderTotalPaise;

    const payload: DraftOrderResponse = {
      ok: true,
      draftOrderId: persisted.draftOrder.id,
      draftedFromMemory: parsed.draftedFromMemory,
      memoryOfflineFallback: parsed.memoryOfflineFallback,
      detectedLanguage: parsed.detectedLanguage,
      items: persisted.itemDtos,
      warnings: parsed.warnings,
      orderTotalPaise: parsed.orderTotalPaise,
      currentBalancePaise,
      projectedBalancePaise,
      canConfirm,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);

export const handleConfirmOrder = withApiHandler<{ orderId: string }>(
  async (req, ctx, requestId) => {
    const { orderId: rawOrderId } = await ctx.params;
    const orderId = parseOrderId(rawOrderId);

    const idempotencyHeader = req.headers.get('idempotency-key')?.trim();
    if (idempotencyHeader && idempotencyHeader.length > 128) {
      throw new ValidationError('Idempotency-Key exceeds 128 characters.');
    }

    let itemsOverride: z.infer<typeof confirmOrderRequestSchema>['items'];
    const rawBody = await req.text();
    if (rawBody.trim().length > 0) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody);
      } catch {
        throw new ValidationError('Invalid JSON request body.');
      }
      const parsedBody = confirmOrderRequestSchema.parse(parsedJson);
      itemsOverride = parsedBody.items;
    }

    let shopId: string;
    let customer: typeof customers.$inferSelect;

    const magicTokenHeader = req.headers.get('x-magic-token')?.trim();
    if (magicTokenHeader) {
      const resolved = await findCustomerByMagicToken(magicTokenHeader);
      if (!resolved) {
        throw new UnauthorizedError('Invalid or expired shop link.');
      }
      customer = resolved.customer;
      shopId = customer.shopId;

      const orderRows = await db
        .select({ customerId: orders.customerId })
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.shopId, shopId)))
        .limit(1);

      const target = orderRows[0];
      if (!target) {
        throw new NotFoundError('Draft order not found.');
      }
      if (target.customerId !== customer.id) {
        throw new ForbiddenError('Cannot confirm another customer order.');
      }
    } else {
      const session = await requireOwnerSession(req);
      shopId = session.shopId;

      const orderRows = await db
        .select({ customerId: orders.customerId })
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.shopId, shopId)))
        .limit(1);

      const target = orderRows[0];
      if (!target) {
        throw new NotFoundError('Draft order not found.');
      }

      const customerRows = await db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.id, target.customerId),
            eq(customers.shopId, shopId),
          ),
        )
        .limit(1);

      const resolvedCustomer = customerRows[0];
      if (!resolvedCustomer) {
        throw new NotFoundError('Customer not found.');
      }
      customer = resolvedCustomer;
    }

    const ledgerResult = await confirmOrderInLedger({
      shopId,
      customerId: customer.id,
      orderId,
      idempotencyKey: idempotencyHeader || undefined,
      items: itemsOverride,
    });

    if (ledgerResult.replayed) {
      const payload: ConfirmOrderResponse = {
        ok: true,
        orderId: ledgerResult.orderId,
        status: 'confirmed',
        totalPaise: ledgerResult.totalPaise,
        newBalancePaise: ledgerResult.newBalancePaise,
        memorySyncStatus: 'synced',
        memoryLearningUntil: customer.memoryLearningUntil
          ? customer.memoryLearningUntil.toISOString()
          : null,
        requestId,
      };
      return jsonWithRequestId(payload, requestId, 200);
    }

    if (/[\u0980-\u09FF]/.test(ledgerResult.rawInputText)) {
      await db
        .update(customers)
        .set({ preferredLanguage: 'bn', updatedAt: new Date() })
        .where(eq(customers.id, customer.id));
    }

    const itemsSummary = ledgerResult.confirmedItems
      .map((item) => `${item.quantity} ${item.unit} ${item.itemName}`)
      .join(', ');

    const syncRes = await syncOrEnqueueAdd({
      shopId,
      customerId: customer.id,
      spaceId: customer.geniffySpaceId,
      input: {
        title: `Confirmed order #${ledgerResult.orderId.slice(0, 8)}`,
        text: `Customer ${customer.name} confirmed an order on ${new Date().toISOString().slice(0, 10)}. Customer message: "${ledgerResult.rawInputText}". Confirmed items: ${itemsSummary}. Order total: ₹${(ledgerResult.totalPaise / 100).toFixed(2)}.`,
        externalId: `order-${ledgerResult.orderId}`,
        labels: { kind: 'order', status: 'confirmed' },
      },
      markLearning: true,
    });

    const payload: ConfirmOrderResponse = {
      ok: true,
      orderId: ledgerResult.orderId,
      status: 'confirmed',
      totalPaise: ledgerResult.totalPaise,
      newBalancePaise: ledgerResult.newBalancePaise,
      memorySyncStatus: syncRes.memorySyncStatus,
      memoryLearningUntil: syncRes.memoryLearningUntil
        ? syncRes.memoryLearningUntil.toISOString()
        : null,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);
