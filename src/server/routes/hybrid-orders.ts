import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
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
import {
  catalogItems,
  creditOverrides,
  customers,
  db,
  orderItems,
  orders,
} from '../db';
import {
  computeLineTotalPaise,
  computeOrderTotalPaise,
  confirmOrderInLedger,
  formatQuantityDecimal,
} from '../db/ledger';
import { getPaymentPattern } from '../payment-pattern/service';
import {
  ConflictError,
  ForbiddenError,
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  UnauthorizedError,
  ValidationError,
  withApiHandler,
} from '../errors';
import {
  addRecentOrderToBriefing,
  isRepeatOrderIntent,
  mergeRepeatOrderItems,
  parseMultilingualOrder,
  shouldMergeRepeatOrderBasket,
} from '../llm/order-parser';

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
      actor.kind === 'customer'
        ? 'customer_magic_link'
        : input.manualItems && input.manualItems.length > 0
          ? 'owner_manual'
          : input.source;

    const catalogRows = await db
      .select()
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.shopId, actor.shopId),
          eq(catalogItems.isActive, true),
        ),
      );

    const catalogDtos: CatalogItemDto[] = catalogRows.map((c) => ({
      id: c.id,
      canonicalName: c.canonicalName,
      aliases: c.aliases,
      defaultUnit: c.defaultUnit,
      unitPricePaise: c.unitPricePaise,
      isActive: c.isActive,
    }));

    let parsed: Awaited<ReturnType<typeof parseMultilingualOrder>>;
    let rawInputForOrder: string;
    let usedOrderHistoryFallback = false;

    if (input.manualItems && input.manualItems.length > 0) {
      const catalogById = new Map(catalogDtos.map((c) => [c.id, c]));
      const manualResolved: OrderItemDto[] = input.manualItems.map((m, idx) => {
        const cat = m.catalogItemId ? catalogById.get(m.catalogItemId) : undefined;
        const unitPricePaise = cat ? cat.unitPricePaise : (m.unitPricePaise ?? 0);
        const isUnpriced = unitPricePaise <= 0;
        const lineTotalPaise = computeLineTotalPaise(m.quantity, unitPricePaise);
        return {
          id: `manual-item-${idx + 1}`,
          catalogItemId: cat ? cat.id : (m.catalogItemId ?? null),
          itemName: cat ? cat.canonicalName : m.itemName.trim(),
          quantity: m.quantity,
          unit: cat ? cat.defaultUnit : m.unit.trim(),
          unitPricePaise,
          lineTotalPaise,
          isUnpriced,
        };
      });

      rawInputForOrder =
        input.rawInputText?.trim() ||
        manualResolved.map((i) => `${i.quantity} ${i.unit} ${i.itemName}`).join(', ');

      parsed = {
        detectedLanguage: actor.customer.preferredLanguage,
        draftedFromMemory: false,
        memoryOfflineFallback: false,
        items: manualResolved,
        warnings: [],
        orderTotalPaise: computeOrderTotalPaise(manualResolved),
      };
    } else {
      rawInputForOrder = input.rawInputText?.trim() ?? '';
      const memoryBriefing = await briefingForCustomer(
        actor.customer.geniffySpaceId,
        rawInputForOrder,
      );
      let effectiveBriefing = memoryBriefing;
      let previousBasket: OrderItemDto[] = [];
      if (isRepeatOrderIntent(rawInputForOrder)) {
        const [recentOrder] = await db
          .select({
            id: orders.id,
            confirmedAt: orders.confirmedAt,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .where(
            and(
              eq(orders.shopId, actor.shopId),
              eq(orders.customerId, actor.customerId),
              inArray(orders.status, ['confirmed', 'delivered']),
            ),
          )
          .orderBy(desc(orders.confirmedAt), desc(orders.createdAt))
          .limit(1);

        if (recentOrder) {
          const historyItems = await db
            .select({
              id: orderItems.id,
              catalogItemId: orderItems.catalogItemId,
              itemName: orderItems.itemName,
              quantity: orderItems.quantity,
              unit: orderItems.unit,
            })
            .from(orderItems)
            .where(eq(orderItems.orderId, recentOrder.id));

          if (historyItems.length > 0) {
            const orderDate = recentOrder.confirmedAt ?? recentOrder.createdAt;
            const activeCatalogById = new Map(
              catalogDtos.map((item) => [item.id, item]),
            );
            previousBasket = historyItems.flatMap((item) => {
              const catalogItem = item.catalogItemId
                ? activeCatalogById.get(item.catalogItemId)
                : undefined;
              if (!catalogItem) {
                return [];
              }
              const quantity = Number(item.quantity);
              return [
                {
                  id: `history-${item.id}`,
                  catalogItemId: catalogItem.id,
                  itemName: catalogItem.canonicalName,
                  quantity,
                  unit: catalogItem.defaultUnit,
                  unitPricePaise: catalogItem.unitPricePaise,
                  lineTotalPaise: computeLineTotalPaise(
                    quantity,
                    catalogItem.unitPricePaise,
                  ),
                  isUnpriced: false,
                },
              ];
            });
            effectiveBriefing = addRecentOrderToBriefing(memoryBriefing, {
              date: orderDate.toLocaleDateString('en-IN', {
                timeZone: 'Asia/Kolkata',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              }),
              items: previousBasket,
            });
            usedOrderHistoryFallback = previousBasket.length > 0;
          }
        }
      }

      parsed = await parseMultilingualOrder({
        rawInputText: rawInputForOrder,
        catalog: catalogDtos,
        memoryBriefing: effectiveBriefing,
      });
      if (
        usedOrderHistoryFallback &&
        shouldMergeRepeatOrderBasket(rawInputForOrder)
      ) {
        parsed.items = mergeRepeatOrderItems(previousBasket, parsed.items);
        parsed.orderTotalPaise = computeOrderTotalPaise(parsed.items);
      }
    }

    const persisted = await db.transaction(async (tx) => {
      const insertedOrders = await tx
        .insert(orders)
        .values({
          shopId: actor.shopId,
          customerId: actor.customerId,
          source: effectiveSource,
          status: 'draft',
          rawInputText: rawInputForOrder,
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

    let ownerCreditWarning: DraftOrderResponse['ownerCreditWarning'] = null;
    if (actor.kind === 'owner') {
      const { pattern } = await getPaymentPattern(
        actor.customerId,
        actor.shopId,
      );
      if (pattern.level === 'watch' || pattern.level === 'high') {
        ownerCreditWarning = pattern;
      }
    }

    const payload: DraftOrderResponse = {
      ok: true,
      draftOrderId: persisted.draftOrder.id,
      draftedFromMemory: parsed.draftedFromMemory,
      memoryOfflineFallback: parsed.memoryOfflineFallback,
      usedOrderHistoryFallback,
      detectedLanguage: parsed.detectedLanguage,
      items: persisted.itemDtos,
      warnings: parsed.warnings,
      orderTotalPaise: parsed.orderTotalPaise,
      currentBalancePaise,
      projectedBalancePaise,
      canConfirm,
      ...(actor.kind === 'owner' ? { ownerCreditWarning } : {}),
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
    let overrideNote: string | undefined;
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
      overrideNote = parsedBody.overrideNote;
    }

    let shopId: string;
    let customer: typeof customers.$inferSelect;
    let isCustomerActor = false;
    let customerApprovalRequired = false;
    let ownerApprovalRequired = false;

    const magicTokenHeader = req.headers.get('x-magic-token')?.trim();
    if (magicTokenHeader) {
      isCustomerActor = true;
      const resolved = await findCustomerByMagicToken(magicTokenHeader);
      if (!resolved) {
        throw new UnauthorizedError('Invalid or expired shop link.');
      }
      customer = resolved.customer;
      shopId = customer.shopId;

      const orderRows = await db
        .select({ customerId: orders.customerId, status: orders.status })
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
      if (
        target.status !== 'draft' &&
        target.status !== 'needs_owner_approval'
      ) {
        throw new ConflictError('This order has already been processed.');
      }
      customerApprovalRequired =
        target.status === 'needs_owner_approval';
    } else {
      const session = await requireOwnerSession(req);
      shopId = session.shopId;

      const orderRows = await db
        .select({ customerId: orders.customerId, status: orders.status })
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.shopId, shopId)))
        .limit(1);

      const target = orderRows[0];
      if (!target) {
        throw new NotFoundError('Draft order not found.');
      }
      ownerApprovalRequired = target.status === 'needs_owner_approval';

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

    if (
      ownerApprovalRequired &&
      (!overrideNote || overrideNote.trim().length === 0)
    ) {
      throw new ValidationError(
        'Please add a note when approving an order held for owner review.',
      );
    }

    if (isCustomerActor) {
      const requestedItems =
        itemsOverride ??
        (await db
          .select({
            catalogItemId: orderItems.catalogItemId,
            itemName: orderItems.itemName,
            quantity: orderItems.quantity,
            unit: orderItems.unit,
          })
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId))).map((item) => ({
          ...item,
          quantity: Number(item.quantity),
        }));

      if (
        requestedItems.length === 0 ||
        requestedItems.some((item) => !item.catalogItemId)
      ) {
        throw new ValidationError(
          'This item is not available in the shop catalogue. Remove unavailable items and try again.',
        );
      }

      const requestedCatalogIds = [
        ...new Set(
          requestedItems.flatMap((item) =>
            item.catalogItemId ? [item.catalogItemId] : [],
          ),
        ),
      ];
      const availableCatalogItems = await db
        .select()
        .from(catalogItems)
        .where(
          and(
            eq(catalogItems.shopId, shopId),
            eq(catalogItems.isActive, true),
            inArray(catalogItems.id, requestedCatalogIds),
          ),
        );
      const availableCatalogById = new Map(
        availableCatalogItems.map((item) => [item.id, item]),
      );

      itemsOverride = requestedItems.map((item) => {
        const catalogItem = item.catalogItemId
          ? availableCatalogById.get(item.catalogItemId)
          : undefined;
        if (!catalogItem) {
          throw new ValidationError(
            'This item is not available in the shop catalogue. Remove unavailable items and try again.',
          );
        }
        return {
          catalogItemId: catalogItem.id,
          itemName: catalogItem.canonicalName,
          quantity: item.quantity,
          unit: catalogItem.defaultUnit,
          unitPricePaise: catalogItem.unitPricePaise,
        };
      });
    }

    // If a customer with a Watch/High pattern submits an order via magic link,
    // hold it as `needs_owner_approval` with a neutral message (never exposing risk level).
    if (isCustomerActor) {
      const { pattern } = await getPaymentPattern(customer.id, shopId);
      if (
        customerApprovalRequired ||
        pattern.level === 'watch' ||
        pattern.level === 'high'
      ) {
        let heldTotalPaise = 0;
        await db.transaction(async (tx) => {
          const orderRows = await tx
            .select()
            .from(orders)
            .where(
              and(
                eq(orders.id, orderId),
                eq(orders.shopId, shopId),
                eq(orders.customerId, customer.id),
              ),
            )
            .limit(1);
          const draft = orderRows[0];
          if (!draft) {
            throw new NotFoundError('Draft order not found.');
          }
          heldTotalPaise = draft.totalPaise;
          if (itemsOverride && itemsOverride.length > 0) {
            const normalized = itemsOverride.map((item) => {
              const unitPrice = item.unitPricePaise ?? 0;
              return {
                catalogItemId: item.catalogItemId ?? null,
                itemName: item.itemName.trim(),
                quantity: formatQuantityDecimal(item.quantity),
                unit: item.unit.trim(),
                unitPricePaise: unitPrice,
                lineTotalPaise: computeLineTotalPaise(item.quantity, unitPrice),
                isUnpriced: unitPrice <= 0,
              };
            });
            heldTotalPaise = computeOrderTotalPaise(normalized);
            await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));
            await tx.insert(orderItems).values(
              normalized.map((n) => ({ ...n, orderId })),
            );
          }

          await tx
            .update(orders)
            .set({
              status: 'needs_owner_approval',
              totalPaise: heldTotalPaise,
              updatedAt: new Date(),
            })
            .where(eq(orders.id, orderId));
        });

        const payload: ConfirmOrderResponse = {
          ok: true,
          orderId,
          status: 'needs_owner_approval',
          customerMessage:
            'Your order has been sent to the shop for confirmation.',
          totalPaise: heldTotalPaise,
          newBalancePaise: customer.cachedBalancePaise,
          memorySyncStatus: 'synced',
          memoryLearningUntil: null,
          requestId,
        };
        return jsonWithRequestId(payload, requestId, 200);
      }
    }

    const ledgerResult = await confirmOrderInLedger({
      shopId,
      customerId: customer.id,
      orderId,
      idempotencyKey: idempotencyHeader || undefined,
      items: itemsOverride,
    });

    if (!isCustomerActor && overrideNote && overrideNote.trim().length > 0) {
      const { pattern } = await getPaymentPattern(customer.id, shopId);
      await db.insert(creditOverrides).values({
        shopId,
        customerId: customer.id,
        orderId: ledgerResult.orderId,
        action: 'approved_order',
        riskLevelAtTime: pattern.level,
        note: overrideNote.trim(),
      });
    }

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
