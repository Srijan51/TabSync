import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { briefingForCustomer } from '@/memory/operations';
import { assertSpaceBelongsToCustomer } from '@/memory/spaces';
import { syncOrEnqueueAdd, syncOrEnqueueCorrect } from '@/memory/sync-queue';
import {
  findCustomerByMagicToken,
  resolveHybridActor,
} from '../auth/magic-link';
import { requireOwnerSession } from '../auth/owner-session';
import {
  confirmOrderRequestSchema,
  draftOrderRequestSchema,
  resolveClarificationRequestSchema,
  type CatalogItemDto,
  type ClarificationAmbiguityType,
  type ClarificationOptionDto,
  type ConfirmOrderResponse,
  type DraftOrderResponse,
  type DraftWarningDto,
  type LanguageCode,
  type OrderItemDto,
  type PendingClarificationDto,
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
import { phraseClarifyingQuestion } from '../llm/clarification-phrasing';
import {
  buildItemsFromOrderId,
  buildVariantCandidates,
  candidateToOptionDto,
  CLARIFICATION_TTL_MS,
  detectLanguageHint,
  detectVariantMatches,
  findCandidates,
  findOrderCandidates,
  isAmbiguous,
  isPureRepeatPhrase,
  loadCustomerHabit,
  matchFreeTextOption,
  normalizeText,
  type CandidateOrderRecord,
  type CandidateVariantRecord,
  type ClarificationCandidate,
} from '../orders/clarification';
import {
  createPendingClarificationRecord,
  expireAndDismissForCustomer,
  findRecentAnsweredClarification,
  getClarificationForCustomer,
  getStoredHabit,
  setOrderSourceNote,
  upsertStoredHabit,
} from '../orders/clarification-store';

const uuidSchema = z.string().uuid('Invalid order ID format.');

function parseOrderId(rawId: string | undefined): string {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new ValidationError('Invalid order ID format.');
  }
  return parsed.data;
}

async function loadActiveCatalog(shopId: string): Promise<CatalogItemDto[]> {
  const catalogRows = await db
    .select()
    .from(catalogItems)
    .where(and(eq(catalogItems.shopId, shopId), eq(catalogItems.isActive, true)));

  return catalogRows.map((c) => ({
    id: c.id,
    canonicalName: c.canonicalName,
    aliases: c.aliases,
    defaultUnit: c.defaultUnit,
    unitPricePaise: c.unitPricePaise,
    isActive: c.isActive,
  }));
}

async function buildDraftFromCandidateSelection(params: {
  shopId: string;
  customerId: string;
  rawInputText: string;
  detectedLanguage: LanguageCode;
  catalog: ReadonlyArray<CatalogItemDto>;
  orderId: string | null;
  catalogItemId: string | null;
  optionLabel: string;
  memoryOffline: boolean;
  forcePureRepeat?: boolean;
}): Promise<{
  detectedLanguage: LanguageCode;
  draftedFromMemory: boolean;
  memoryOfflineFallback: boolean;
  items: OrderItemDto[];
  warnings: DraftWarningDto[];
  orderTotalPaise: number;
}> {
  const warnings: DraftWarningDto[] = [];
  if (params.memoryOffline) {
    warnings.push({
      code: 'MEMORY_OFFLINE',
      message: 'Memory is temporarily offline — drafted from ledger history.',
    });
  }

  if (params.orderId) {
    const base = await buildItemsFromOrderId({
      shopId: params.shopId,
      customerId: params.customerId,
      orderId: params.orderId,
      catalog: params.catalog,
    });

    if (base.hasUnavailableItems) {
      warnings.push({
        code: 'UNAVAILABLE_CANDIDATE_ITEMS',
        message: 'Some items may be unavailable or need a price.',
      });
    }

    if (
      params.forcePureRepeat ||
      isPureRepeatPhrase(params.rawInputText) ||
      base.items.length === 0
    ) {
      return {
        detectedLanguage: params.detectedLanguage,
        draftedFromMemory: true,
        memoryOfflineFallback: params.memoryOffline,
        items: base.items,
        warnings,
        orderTotalPaise: computeOrderTotalPaise(base.items),
      };
    }

    // Message includes additions/edits (e.g. "same as last time, plus 2 kg atta")
    const summaryText = base.items
      .map((i) => `${i.quantity} ${i.unit} ${i.itemName}`)
      .join(', ');
    try {
      const merged = await parseMultilingualOrder({
        rawInputText: params.rawInputText,
        catalog: params.catalog,
        memoryBriefing: {
          ok: true,
          rawText: summaryText,
          wrappedPromptBlock: `<memory>\nChosen reference order (${params.optionLabel}): ${summaryText}\n</memory>`,
          hasMemory: true,
          offline: params.memoryOffline,
        },
      });
      if (merged.items.length > 0) {
        return {
          ...merged,
          warnings: [
            ...warnings,
            ...merged.warnings.filter((w) => w.code !== 'MEMORY_OFFLINE'),
          ],
          draftedFromMemory: true,
        };
      }
    } catch {
      // Fall back safely to exact chosen base order items
    }

    return {
      detectedLanguage: params.detectedLanguage,
      draftedFromMemory: true,
      memoryOfflineFallback: params.memoryOffline,
      items: base.items,
      warnings,
      orderTotalPaise: computeOrderTotalPaise(base.items),
    };
  }

  // Item variant candidate
  if (params.catalogItemId) {
    const chosenItem = params.catalog.find((c) => c.id === params.catalogItemId);
    if (chosenItem) {
      try {
        const parsed = await parseMultilingualOrder({
          rawInputText: params.rawInputText,
          catalog: params.catalog,
          memoryBriefing: {
            ok: true,
            rawText: `Customer specifically selected "${chosenItem.canonicalName}".`,
            wrappedPromptBlock: `<memory>\nCustomer specifically selected "${chosenItem.canonicalName}" (unit: ${chosenItem.defaultUnit}) for the ambiguous item in their message.\n</memory>`,
            hasMemory: true,
            offline: params.memoryOffline,
          },
        });
        if (parsed.items.length > 0) {
          return {
            ...parsed,
            draftedFromMemory: true,
          };
        }
      } catch {
        // Fall through to deterministic 1-item draft
      }

      const qtyMatch = /(\d+(?:\.\d+)?)/.exec(params.rawInputText);
      const qty = qtyMatch ? Number(qtyMatch[1]) : 1;
      const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 1;
      const lineTotalPaise = computeLineTotalPaise(
        safeQty,
        chosenItem.unitPricePaise,
      );
      return {
        detectedLanguage: params.detectedLanguage,
        draftedFromMemory: true,
        memoryOfflineFallback: params.memoryOffline,
        items: [
          {
            id: 'clarified-item-1',
            catalogItemId: chosenItem.id,
            itemName: chosenItem.canonicalName,
            quantity: safeQty,
            unit: chosenItem.defaultUnit,
            unitPricePaise: chosenItem.unitPricePaise,
            lineTotalPaise,
            isUnpriced: false,
          },
        ],
        warnings,
        orderTotalPaise: lineTotalPaise,
      };
    }
  }

  return {
    detectedLanguage: params.detectedLanguage,
    draftedFromMemory: false,
    memoryOfflineFallback: params.memoryOffline,
    items: [],
    warnings,
    orderTotalPaise: 0,
  };
}

async function persistDraftOrderRecord(params: {
  shopId: string;
  customerId: string;
  source: 'customer_magic_link' | 'owner_shorthand' | 'owner_manual';
  rawInputText: string;
  draftedFromMemory: boolean;
  draftSourceNote: string | null;
  items: ReadonlyArray<OrderItemDto>;
  orderTotalPaise: number;
}): Promise<{ draftOrderId: string; itemDtos: OrderItemDto[] }> {
  const result = await db.transaction(async (tx) => {
    const insertedOrders = await tx
      .insert(orders)
      .values({
        shopId: params.shopId,
        customerId: params.customerId,
        source: params.source,
        status: 'draft',
        rawInputText: params.rawInputText,
        draftedFromMemory: params.draftedFromMemory,
        totalPaise: params.orderTotalPaise,
      })
      .returning();

    const draftOrder = insertedOrders[0];
    if (!draftOrder) {
      throw new Error('Failed to create draft order.');
    }

    let itemDtos: OrderItemDto[] = [];
    if (params.items.length > 0) {
      const insertedItems = await tx
        .insert(orderItems)
        .values(
          params.items.map((item) => ({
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
        ...(params.items[idx]?.ambiguityNote
          ? { ambiguityNote: params.items[idx]?.ambiguityNote }
          : {}),
      }));
    }

    return { draftOrderId: draftOrder.id, itemDtos };
  });

  setOrderSourceNote(result.draftOrderId, params.draftSourceNote);
  return result;
}

type DraftParsedShape = {
  detectedLanguage: LanguageCode;
  draftedFromMemory: boolean;
  memoryOfflineFallback: boolean;
  items: OrderItemDto[];
  warnings: DraftWarningDto[];
  orderTotalPaise: number;
};

type CandidateWorkflowResult =
  | { kind: 'clarification'; response: DraftOrderResponse }
  | {
      kind: 'draft';
      parsed: DraftParsedShape;
      draftSourceNote: string | null;
      clarificationId: string | null;
      canChangeClarificationChoice: boolean;
    }
  | { kind: 'no_candidates' };

async function evaluateCandidatesOrClarify(params: {
  shopId: string;
  customerId: string;
  effectiveSource: 'customer_magic_link' | 'owner_shorthand' | 'owner_manual';
  rawInputForOrder: string;
  catalogDtos: ReadonlyArray<CatalogItemDto>;
  ambiguityType: ClarificationAmbiguityType;
  candidates: ReadonlyArray<ClarificationCandidate>;
  memoryOffline: boolean;
  currentBalancePaise: number;
  now: Date;
  requestId: string;
  forcePureRepeat?: boolean;
}): Promise<CandidateWorkflowResult> {
  if (params.candidates.length === 0) {
    return { kind: 'no_candidates' };
  }

  const detectedLanguage = detectLanguageHint(params.rawInputForOrder);

  // Reuse already-answered choice if the customer asks the exact same ambiguous
  // phrase again within the active 30-minute chat window.
  const recentAnswered = findRecentAnsweredClarification({
    shopId: params.shopId,
    customerId: params.customerId,
    ambiguityType: params.ambiguityType,
    now: params.now,
  });
  if (
    recentAnswered &&
    recentAnswered.selectedOptionId &&
    normalizeText(recentAnswered.rawInputText) ===
      normalizeText(params.rawInputForOrder)
  ) {
    const reusedOpt = recentAnswered.optionsJson.find(
      (o) => o.optionId === recentAnswered.selectedOptionId,
    );
    if (reusedOpt) {
      const parsed = await buildDraftFromCandidateSelection({
        shopId: params.shopId,
        customerId: params.customerId,
        rawInputText: params.rawInputForOrder,
        detectedLanguage,
        catalog: params.catalogDtos,
        orderId: reusedOpt.orderId,
        catalogItemId: reusedOpt.catalogItemId,
        optionLabel: reusedOpt.dateLabel,
        memoryOffline: params.memoryOffline,
        forcePureRepeat: params.forcePureRepeat,
      });
      return {
        kind: 'draft',
        parsed,
        draftSourceNote:
          reusedOpt.kind === 'order'
            ? `Customer chose ${reusedOpt.dateLabel} order`
            : `Customer chose ${reusedOpt.title}`,
        clarificationId: recentAnswered.id,
        canChangeClarificationChoice: true,
      };
    }
  }

  const habit = await loadCustomerHabit(
    params.shopId,
    params.customerId,
    params.ambiguityType,
  );

  const decision = isAmbiguous({
    ambiguityType: params.ambiguityType,
    candidates: params.candidates,
    habit,
    memoryOnline: !params.memoryOffline,
  });

  if (decision.status === 'ambiguous') {
    const optionDtos = decision.candidates.map((cand, idx) =>
      candidateToOptionDto(cand, idx),
    );
    const questionText = await phraseClarifyingQuestion({
      ambiguityType: params.ambiguityType,
      language: detectedLanguage,
      rawInputText: params.rawInputForOrder,
      optionTitles: optionDtos.map((o) => o.title),
      attemptCount: 1,
    });

    const expiresAt = new Date(Date.now() + CLARIFICATION_TTL_MS);
    const created = createPendingClarificationRecord({
      shopId: params.shopId,
      customerId: params.customerId,
      source: params.effectiveSource,
      ambiguityType: params.ambiguityType,
      rawInputText: params.rawInputForOrder,
      detectedLanguage,
      questionText,
      optionsJson: optionDtos,
      expiresAt,
    });

    const clarificationDto: PendingClarificationDto = {
      clarificationId: created.id,
      ambiguityType: created.ambiguityType,
      questionText: created.questionText,
      detectedLanguage: created.detectedLanguage,
      rawInputText: created.rawInputText,
      attemptCount: created.attemptCount,
      options: optionDtos,
      expiresAt: created.expiresAt.toISOString(),
    };

    return {
      kind: 'clarification',
      response: {
        ok: true,
        status: 'clarification_required',
        clarification: clarificationDto,
        draftOrderId: '',
        draftedFromMemory: false,
        memoryOfflineFallback: params.memoryOffline,
        detectedLanguage,
        items: [],
        warnings: [],
        orderTotalPaise: 0,
        currentBalancePaise: params.currentBalancePaise,
        projectedBalancePaise: params.currentBalancePaise,
        canConfirm: false,
        requestId: params.requestId,
      },
    };
  }

  if (
    (decision.status === 'habit_shortcut' || decision.status === 'clear') &&
    decision.chosenCandidate
  ) {
    const chosen = decision.chosenCandidate;
    const isHabit = decision.status === 'habit_shortcut';
    if (chosen.kind === 'order') {
      const orderCand = chosen as CandidateOrderRecord;
      const parsed = await buildDraftFromCandidateSelection({
        shopId: params.shopId,
        customerId: params.customerId,
        rawInputText: params.rawInputForOrder,
        detectedLanguage,
        catalog: params.catalogDtos,
        orderId: orderCand.orderId,
        catalogItemId: null,
        optionLabel: orderCand.dateLabel,
        memoryOffline: params.memoryOffline,
        forcePureRepeat: params.forcePureRepeat,
      });
      return {
        kind: 'draft',
        parsed,
        draftSourceNote: isHabit ? 'Drafted without asking (habit)' : null,
        clarificationId: null,
        canChangeClarificationChoice: false,
      };
    }

    const varCand = chosen as CandidateVariantRecord;
    const parsed = await buildDraftFromCandidateSelection({
      shopId: params.shopId,
      customerId: params.customerId,
      rawInputText: params.rawInputForOrder,
      detectedLanguage,
      catalog: params.catalogDtos,
      orderId: null,
      catalogItemId: varCand.catalogItemId,
      optionLabel: varCand.itemName,
      memoryOffline: params.memoryOffline,
      forcePureRepeat: params.forcePureRepeat,
    });
    return {
      kind: 'draft',
      parsed,
      draftSourceNote: isHabit ? 'Drafted without asking (habit)' : null,
      clarificationId: null,
      canChangeClarificationChoice: false,
    };
  }

  return { kind: 'no_candidates' };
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

    const catalogDtos = await loadActiveCatalog(actor.shopId);

    let parsed: DraftParsedShape;
    let rawInputForOrder: string;
    let usedOrderHistoryFallback = false;
    let draftSourceNote: string | null = null;
    let clarificationId: string | null = null;
    let canChangeClarificationChoice = false;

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
      const now = new Date();

      // Expire timed-out pending clarifications and dismiss any stale unanswered one
      // because the customer started a fresh message.
      expireAndDismissForCustomer(actor.shopId, actor.customerId, now);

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

      // Stage 1 (fast deterministic path): explicit repeat / time-window / variant rules
      const candidateResult = await findCandidates({
        shopId: actor.shopId,
        customerId: actor.customerId,
        rawInputText: rawInputForOrder,
        catalog: catalogDtos,
      });

      let candidateSelected = false;
      if (candidateResult) {
        const workflow = await evaluateCandidatesOrClarify({
          shopId: actor.shopId,
          customerId: actor.customerId,
          effectiveSource,
          rawInputForOrder,
          catalogDtos,
          ambiguityType: candidateResult.ambiguityType,
          candidates: candidateResult.candidates,
          memoryOffline: memoryBriefing.offline,
          currentBalancePaise: actor.customer.cachedBalancePaise,
          now,
          requestId,
        });

        if (workflow.kind === 'clarification') {
          return jsonWithRequestId(workflow.response, requestId, 200);
        }
        if (workflow.kind === 'draft') {
          parsed = workflow.parsed;
          candidateSelected = true;
          draftSourceNote = workflow.draftSourceNote;
          clarificationId = workflow.clarificationId;
          canChangeClarificationChoice = workflow.canChangeClarificationChoice;
        } else {
          parsed = await parseMultilingualOrder({
            rawInputText: rawInputForOrder,
            catalog: catalogDtos,
            memoryBriefing: effectiveBriefing,
          });
        }
      } else {
        // Stage 2 (semantic LLM fallback): handles unforeseen paraphrases, typos, and mixed-language phrasing
        const llmDraft = await parseMultilingualOrder({
          rawInputText: rawInputForOrder,
          catalog: catalogDtos,
          memoryBriefing: effectiveBriefing,
        });

        const hasAmbiguousWarning = llmDraft.warnings.some(
          (w) =>
            w.code === 'AMBIGUOUS_REFERENCE' ||
            w.code === 'NO_HISTORY_FIRST_TIME',
        );

        let fallbackCandidates: {
          ambiguityType: ClarificationAmbiguityType;
          candidates: ClarificationCandidate[];
        } | null = null;

        if (
          llmDraft.referenceIntent === 'past_order' ||
          llmDraft.referenceIntent === 'time_window' ||
          (llmDraft.items.length === 0 && hasAmbiguousWarning)
        ) {
          fallbackCandidates = await findOrderCandidates({
            shopId: actor.shopId,
            customerId: actor.customerId,
            ambiguityType:
              llmDraft.referenceIntent === 'time_window'
                ? 'time_window'
                : 'past_order',
            catalog: catalogDtos,
          });
        } else if (
          llmDraft.referenceIntent === 'item_variant' &&
          llmDraft.ambiguousItemQuery
        ) {
          const variantMatch = detectVariantMatches(
            llmDraft.ambiguousItemQuery,
            catalogDtos,
          );
          if (variantMatch) {
            fallbackCandidates = {
              ambiguityType: 'item_variant',
              candidates: buildVariantCandidates(
                variantMatch.variantMatches,
                variantMatch.variantQuery,
              ),
            };
          }
        }

        if (fallbackCandidates && fallbackCandidates.candidates.length > 0) {
          const workflow = await evaluateCandidatesOrClarify({
            shopId: actor.shopId,
            customerId: actor.customerId,
            effectiveSource,
            rawInputForOrder,
            catalogDtos,
            ambiguityType: fallbackCandidates.ambiguityType,
            candidates: fallbackCandidates.candidates,
            memoryOffline: memoryBriefing.offline,
            currentBalancePaise: actor.customer.cachedBalancePaise,
            now,
            requestId,
            forcePureRepeat: llmDraft.isPureRepeat,
          });

          if (workflow.kind === 'clarification') {
            return jsonWithRequestId(workflow.response, requestId, 200);
          }
          if (workflow.kind === 'draft') {
            parsed = workflow.parsed;
            candidateSelected = true;
            draftSourceNote = workflow.draftSourceNote;
            clarificationId = workflow.clarificationId;
            canChangeClarificationChoice =
              workflow.canChangeClarificationChoice;
          } else {
            parsed = llmDraft;
          }
        } else {
          parsed = llmDraft;
        }
      }

      if (
        !candidateSelected &&
        usedOrderHistoryFallback &&
        shouldMergeRepeatOrderBasket(rawInputForOrder)
      ) {
        parsed.items = mergeRepeatOrderItems(previousBasket, parsed.items);
        parsed.orderTotalPaise = computeOrderTotalPaise(parsed.items);
      }
    }

    const persisted = await persistDraftOrderRecord({
      shopId: actor.shopId,
      customerId: actor.customerId,
      source: effectiveSource,
      rawInputText: rawInputForOrder,
      draftedFromMemory: parsed.draftedFromMemory,
      draftSourceNote,
      items: parsed.items,
      orderTotalPaise: parsed.orderTotalPaise,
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
      status: 'draft',
      draftOrderId: persisted.draftOrderId,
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
      draftSourceNote,
      clarificationId,
      canChangeClarificationChoice,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);

export const handleResolveClarification = withApiHandler(
  async (req, _ctx, requestId) => {
    const input = await parseJsonBody(req, resolveClarificationRequestSchema);
    const actor = await resolveHybridActor(req, input.customerId);

    assertSpaceBelongsToCustomer(
      actor.customer.geniffySpaceId,
      actor.shopId,
      actor.customerId,
    );

    const clarification = getClarificationForCustomer({
      clarificationId: input.clarificationId,
      shopId: actor.shopId,
      customerId: actor.customerId,
    });
    if (!clarification) {
      throw new NotFoundError('Clarifying question not found.');
    }

    const now = new Date();

    if (input.reopen) {
      const nextExpiry = new Date(Date.now() + CLARIFICATION_TTL_MS);
      clarification.status = 'pending';
      clarification.expiresAt = nextExpiry;
      clarification.updatedAt = now;

      const response: DraftOrderResponse = {
        ok: true,
        status: 'clarification_required',
        clarification: {
          clarificationId: clarification.id,
          ambiguityType: clarification.ambiguityType,
          questionText: clarification.questionText,
          detectedLanguage: clarification.detectedLanguage,
          rawInputText: clarification.rawInputText,
          attemptCount: clarification.attemptCount,
          options: clarification.optionsJson,
          expiresAt: nextExpiry.toISOString(),
        },
        draftOrderId: '',
        draftedFromMemory: false,
        memoryOfflineFallback: false,
        detectedLanguage: clarification.detectedLanguage,
        items: [],
        warnings: [],
        orderTotalPaise: 0,
        currentBalancePaise: actor.customer.cachedBalancePaise,
        projectedBalancePaise: actor.customer.cachedBalancePaise,
        canConfirm: false,
        requestId,
      };
      return jsonWithRequestId(response, requestId, 200);
    }

    if (input.dismiss) {
      clarification.status = 'dismissed';
      clarification.updatedAt = now;

      return jsonWithRequestId(
        {
          ok: true,
          status: 'dismissed' as const,
          requestId,
        },
        requestId,
        200,
      );
    }

    if (clarification.expiresAt.getTime() <= now.getTime()) {
      clarification.status = 'expired';
      clarification.updatedAt = now;
      throw new ConflictError(
        'That clarifying question expired. Please send your order message again.',
      );
    }

    let chosenOption: ClarificationOptionDto | null = null;
    let usedFallback = false;

    if (input.selectedOptionId) {
      chosenOption =
        clarification.optionsJson.find(
          (o) => o.optionId === input.selectedOptionId,
        ) ?? null;
      if (!chosenOption) {
        throw new ValidationError('Selected option is invalid.');
      }
    } else if (input.freeTextAnswer) {
      chosenOption = matchFreeTextOption(
        input.freeTextAnswer,
        clarification.optionsJson,
      );

      if (!chosenOption && clarification.attemptCount === 1) {
        const nextAttempt = 2;
        const reaskQuestion = await phraseClarifyingQuestion({
          ambiguityType: clarification.ambiguityType,
          language: clarification.detectedLanguage,
          rawInputText: input.freeTextAnswer,
          optionTitles: clarification.optionsJson.map((o) => o.title),
          attemptCount: nextAttempt,
        });

        clarification.attemptCount = nextAttempt;
        clarification.questionText = reaskQuestion;
        clarification.updatedAt = now;

        const response: DraftOrderResponse = {
          ok: true,
          status: 'clarification_required',
          clarification: {
            clarificationId: clarification.id,
            ambiguityType: clarification.ambiguityType,
            questionText: reaskQuestion,
            detectedLanguage: clarification.detectedLanguage,
            rawInputText: clarification.rawInputText,
            attemptCount: nextAttempt,
            options: clarification.optionsJson,
            expiresAt: clarification.expiresAt.toISOString(),
          },
          draftOrderId: '',
          draftedFromMemory: false,
          memoryOfflineFallback: false,
          detectedLanguage: clarification.detectedLanguage,
          items: [],
          warnings: [],
          orderTotalPaise: 0,
          currentBalancePaise: actor.customer.cachedBalancePaise,
          projectedBalancePaise: actor.customer.cachedBalancePaise,
          canConfirm: false,
          requestId,
        };
        return jsonWithRequestId(response, requestId, 200);
      }

      if (!chosenOption) {
        // Attempt 2+ unclear: fall back to the most recent candidate with please-check label
        chosenOption = clarification.optionsJson[0] ?? null;
        usedFallback = true;
      }
    }

    if (!chosenOption) {
      throw new ValidationError('Could not match a candidate option.');
    }

    const catalogDtos = await loadActiveCatalog(actor.shopId);
    const parsed = await buildDraftFromCandidateSelection({
      shopId: actor.shopId,
      customerId: actor.customerId,
      rawInputText: clarification.rawInputText,
      detectedLanguage: clarification.detectedLanguage,
      catalog: catalogDtos,
      orderId: chosenOption.orderId,
      catalogItemId: chosenOption.catalogItemId,
      optionLabel: chosenOption.dateLabel,
      memoryOffline: false,
    });

    const draftSourceNote = usedFallback
      ? 'Drafted from most recent order — please check'
      : chosenOption.kind === 'order'
        ? `Customer chose ${chosenOption.dateLabel} order`
        : `Customer chose ${chosenOption.title}`;

    const persisted = await persistDraftOrderRecord({
      shopId: actor.shopId,
      customerId: actor.customerId,
      source: clarification.source,
      rawInputText: clarification.rawInputText,
      draftedFromMemory: parsed.draftedFromMemory,
      draftSourceNote,
      items: parsed.items,
      orderTotalPaise: parsed.orderTotalPaise,
    });

    clarification.status = 'answered';
    clarification.selectedOptionId = chosenOption.optionId;
    clarification.resultingOrderId = persisted.draftOrderId;
    clarification.updatedAt = now;

    // Only track habit & save choice to Geniffy when the customer explicitly chose
    if (!usedFallback) {
      const existingHabit = getStoredHabit(
        actor.shopId,
        actor.customerId,
        clarification.ambiguityType,
      );
      const samePattern =
        existingHabit?.preferredPatternKey === chosenOption.patternKey;
      const nextCount = samePattern ? existingHabit.consecutiveCount + 1 : 1;

      upsertStoredHabit({
        shopId: actor.shopId,
        customerId: actor.customerId,
        ambiguityType: clarification.ambiguityType,
        preferredPatternKey: chosenOption.patternKey,
        preferredLabel: chosenOption.title,
        consecutiveCount: nextCount,
        lastChosenOrderId: chosenOption.orderId,
      });

      if (existingHabit && !samePattern) {
        await syncOrEnqueueCorrect({
          shopId: actor.shopId,
          customerId: actor.customerId,
          spaceId: actor.customer.geniffySpaceId,
          input: {
            title: `Updated preference for ${actor.customer.name}`,
            matchQuery: 'chose',
            text: `${actor.customer.name} chose ${chosenOption.title} (${chosenOption.keyItemsSummary}) when saying "${clarification.rawInputText}" on ${now.toISOString().slice(0, 10)}, changing from previous preference.`,
          },
          markLearning: true,
        });
      }

      // Save customer's explicit action to Geniffy (never save LLM guesses or questions)
      await syncOrEnqueueAdd({
        shopId: actor.shopId,
        customerId: actor.customerId,
        spaceId: actor.customer.geniffySpaceId,
        input: {
          title: `Clarified choice (${chosenOption.dateLabel})`,
          externalId: `clarify-${clarification.id}`,
          text: `${actor.customer.name} chose ${chosenOption.title} (${chosenOption.keyItemsSummary}) when saying "${clarification.rawInputText}" (${now.toISOString().slice(0, 10)}).`,
          labels: {
            kind: 'clarification_choice',
            ambiguityType: clarification.ambiguityType,
          },
        },
        markLearning: true,
      });
    }

    const canConfirm =
      persisted.itemDtos.length > 0 &&
      persisted.itemDtos.every(
        (item) => !item.isUnpriced && item.unitPricePaise > 0,
      );

    const currentBalancePaise = actor.customer.cachedBalancePaise;
    const projectedBalancePaise = currentBalancePaise + parsed.orderTotalPaise;

    const payload: DraftOrderResponse = {
      ok: true,
      status: 'draft',
      draftOrderId: persisted.draftOrderId,
      draftedFromMemory: parsed.draftedFromMemory,
      memoryOfflineFallback: parsed.memoryOfflineFallback,
      detectedLanguage: parsed.detectedLanguage,
      items: persisted.itemDtos,
      warnings: parsed.warnings,
      orderTotalPaise: parsed.orderTotalPaise,
      currentBalancePaise,
      projectedBalancePaise,
      canConfirm,
      draftSourceNote,
      clarificationId: clarification.id,
      canChangeClarificationChoice: true,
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
