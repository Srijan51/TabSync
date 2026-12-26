import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { assertSpaceBelongsToCustomer } from '@/memory/spaces';
import { syncOrEnqueueAdd } from '@/memory/sync-queue';
import {
  buildMagicLinkUrl,
  encryptMagicToken,
  generateMagicToken,
  hashMagicToken,
  resolveRequestBaseUrl,
} from '../auth/magic-link';
import { requireOwnerSession } from '../auth/owner-session';
import {
  ocrCommitRequestSchema,
  ocrExtractRequestSchema,
  type CatalogItemDto,
  type OcrCommitResponse,
  type OcrCommitResultItemDto,
  type OcrExtractResponse,
  type OcrResolvedItemDto,
} from '../contracts';
import {
  catalogItems,
  customers,
  db,
  orderItems,
  orders,
  paymentPromises,
} from '../db';
import {
  confirmOrderInLedger,
  createCustomerWithOpeningBalance,
  formatQuantityDecimal,
  recordDiaryBalanceAdjustmentInLedger,
  recordPaymentInLedger,
} from '../db/ledger';
import {
  ConflictError,
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  withApiHandler,
} from '../errors';
import { extractKhataFromImages } from '../llm/khata-ocr';
import { matchExtractedEntryToCustomer } from '../orders/khata-matcher';

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

async function createAndConfirmDiaryOrder(params: {
  shopId: string;
  customerId: string;
  amountPaise: number;
  itemsSummary: string | null | undefined;
  resolvedItems?: ReadonlyArray<OcrResolvedItemDto>;
  isDelivered?: boolean;
}): Promise<{ newBalancePaise: number; catalogItemCount: number } | null> {
  const orderTitle = params.itemsSummary?.trim() || 'Khata diary purchase';

  const pricedResolved = (params.resolvedItems ?? []).filter(
    (it) => it.matchedCatalog && it.catalogItemId && it.unitPricePaise > 0,
  );

  const lines: Array<{
    catalogItemId: string | null;
    itemName: string;
    quantity: string;
    unit: string;
    unitPricePaise: number;
    lineTotalPaise: number;
  }> = [];

  if (pricedResolved.length > 0) {
    let sumPaise = 0;
    for (const it of pricedResolved) {
      sumPaise += it.lineTotalPaise;
      lines.push({
        catalogItemId: it.catalogItemId,
        itemName: it.itemName.slice(0, 120),
        quantity: formatQuantityDecimal(it.quantity),
        unit: it.unit.slice(0, 20),
        unitPricePaise: it.unitPricePaise,
        lineTotalPaise: it.lineTotalPaise,
      });
    }

    // Preserve the owner-confirmed diary total if it intentionally differs from catalog sum
    const diff = params.amountPaise - sumPaise;
    if (diff > 0) {
      lines.push({
        catalogItemId: null,
        itemName: 'Additional diary item / adjustment',
        quantity: '1.000',
        unit: 'entry',
        unitPricePaise: diff,
        lineTotalPaise: diff,
      });
    }
  }

  if (lines.length === 0 || (pricedResolved.length > 0 && params.amountPaise < lines.reduce((s, l) => s + l.lineTotalPaise, 0))) {
    lines.length = 0;
    lines.push({
      catalogItemId: null,
      itemName: orderTitle.slice(0, 120),
      quantity: '1.000',
      unit: 'entry',
      unitPricePaise: params.amountPaise,
      lineTotalPaise: params.amountPaise,
    });
  }

  const totalPaise = lines.reduce((s, l) => s + l.lineTotalPaise, 0);

  const [draft] = await db
    .insert(orders)
    .values({
      shopId: params.shopId,
      customerId: params.customerId,
      source: 'owner_manual',
      status: 'draft',
      rawInputText: orderTitle,
      draftedFromMemory: false,
      totalPaise,
    })
    .returning();

  if (!draft) {
    return null;
  }

  await db.insert(orderItems).values(
    lines.map((l) => ({
      orderId: draft.id,
      catalogItemId: l.catalogItemId,
      itemName: l.itemName,
      quantity: l.quantity,
      unit: l.unit,
      unitPricePaise: l.unitPricePaise,
      lineTotalPaise: l.lineTotalPaise,
      isUnpriced: false,
    })),
  );

  const confirmed = await confirmOrderInLedger({
    shopId: params.shopId,
    customerId: params.customerId,
    orderId: draft.id,
  });

  if (params.isDelivered) {
    await db
      .update(orders)
      .set({
        status: 'delivered',
        deliveredAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, draft.id), eq(orders.shopId, params.shopId)));
  }

  return {
    newBalancePaise: confirmed.newBalancePaise,
    catalogItemCount: pricedResolved.length,
  };
}

function buildDiaryMemoryText(params: {
  customerName: string;
  preferredLanguage: string;
  entryKind: string;
  signedPaise: number;
  itemsSummary: string | null | undefined;
  resolvedItems?: ReadonlyArray<OcrResolvedItemDto>;
  promisedDate?: string | null;
  promisedAmountPaise?: number | null;
  notes: string | null | undefined;
  rawExcerpt: string | undefined;
}): string {
  const parts: string[] = [
    `${params.customerName} (preferred language: ${params.preferredLanguage}) — imported from physical khata diary.`,
  ];

  if (params.entryKind === 'opening_balance' && params.signedPaise !== 0) {
    parts.push(
      params.signedPaise < 0
        ? `Diary opening advance: ${formatRupees(Math.abs(params.signedPaise))}.`
        : `Diary carried due: ${formatRupees(params.signedPaise)}.`,
    );
  } else if (params.entryKind === 'credit_order' && params.signedPaise > 0) {
    parts.push(`Diary credit purchase: ${formatRupees(params.signedPaise)}.`);
  } else if (params.entryKind === 'payment' && params.signedPaise > 0) {
    parts.push(`Diary payment recorded: ${formatRupees(params.signedPaise)}.`);
  }

  const matchedNames = (params.resolvedItems ?? [])
    .filter((i) => i.matchedCatalog)
    .map((i) => `${i.quantity} ${i.unit} ${i.itemName}`);

  if (matchedNames.length > 0) {
    parts.push(`Verified items: ${matchedNames.join(', ')}.`);
  } else if (params.itemsSummary?.trim()) {
    parts.push(`Items: ${params.itemsSummary.trim()}.`);
  }

  if (params.promisedDate) {
    const pAmt =
      params.promisedAmountPaise && params.promisedAmountPaise > 0
        ? ` ${formatRupees(params.promisedAmountPaise)}`
        : '';
    parts.push(`Promised to pay${pAmt} by ${params.promisedDate}.`);
  }

  if (params.notes?.trim()) {
    parts.push(`Diary note: ${params.notes.trim()}.`);
  } else if (params.rawExcerpt?.trim()) {
    parts.push(`Diary excerpt: ${params.rawExcerpt.trim()}.`);
  }

  return parts.join(' ');
}

export const handleOcrExtract = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const input = await parseJsonBody(req, ocrExtractRequestSchema);

    const [catalogRows, customerRows] = await Promise.all([
      db
        .select()
        .from(catalogItems)
        .where(
          and(
            eq(catalogItems.shopId, session.shopId),
            eq(catalogItems.isActive, true),
          ),
        ),
      db
        .select({
          id: customers.id,
          name: customers.name,
          phone: customers.phone,
          balancePaise: customers.cachedBalancePaise,
          preferredLanguage: customers.preferredLanguage,
        })
        .from(customers)
        .where(eq(customers.shopId, session.shopId))
        .orderBy(asc(customers.name)),
    ]);

    const catalog: CatalogItemDto[] = catalogRows.map((c) => ({
      id: c.id,
      canonicalName: c.canonicalName,
      aliases: c.aliases,
      defaultUnit: c.defaultUnit,
      unitPricePaise: c.unitPricePaise,
      isActive: c.isActive,
    }));

    const extracted = await extractKhataFromImages({
      images: input.images,
      catalog,
      existingCustomers: customerRows,
      hint: input.hint,
    });

    const entries = extracted.entries.map((entry) =>
      matchExtractedEntryToCustomer(entry, customerRows, catalog),
    );
    const autoApprovableCount = entries.filter((e) => e.autoApprovable).length;

    const payload: OcrExtractResponse = {
      ok: true,
      pageSummary: extracted.pageSummary,
      entries,
      autoApprovableCount,
      existingCustomers: customerRows,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);

export const handleOcrCommit = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const input = await parseJsonBody(req, ocrCommitRequestSchema);
    const baseUrl = resolveRequestBaseUrl(req);

    const createPhones = input.entries
      .filter((e) => e.mode === 'create')
      .map((e) => (e.phone ?? '').trim());

    const seenCreatePhones = new Set<string>();
    for (const phone of createPhones) {
      if (seenCreatePhones.has(phone)) {
        throw new ConflictError(
          `Multiple entries use the same phone number (${phone}). Assign unique phone numbers or update the existing customer.`,
        );
      }
      seenCreatePhones.add(phone);
    }

    if (createPhones.length > 0) {
      const conflicts = await db
        .select({ name: customers.name, phone: customers.phone })
        .from(customers)
        .where(
          and(
            eq(customers.shopId, session.shopId),
            inArray(customers.phone, createPhones),
          ),
        );
      if (conflicts[0]) {
        throw new ConflictError(
          `Phone ${conflicts[0].phone} already belongs to "${conflicts[0].name}". Choose "Update existing customer" for that row instead.`,
        );
      }
    }

    const results: OcrCommitResultItemDto[] = [];
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let promisesCreatedCount = 0;

    for (const item of input.entries) {
      if (item.mode === 'skip') {
        skippedCount += 1;
        results.push({
          tempId: item.tempId,
          action: 'skipped',
          customerId: null,
          customerName: item.name,
          newBalancePaise: null,
          magicLinkUrl: null,
          promiseCreated: false,
          catalogItemCount: 0,
          memorySyncStatus: null,
        });
        continue;
      }

      const signedOpeningPaise =
        item.entryKind === 'opening_balance'
          ? item.isAdvance
            ? -Math.abs(item.amountPaise)
            : Math.abs(item.amountPaise)
          : 0;

      const noteSnippet = [item.itemsSummary?.trim(), item.notes?.trim()]
        .filter(Boolean)
        .join(' — ');

      let targetCustomerId: string;
      let targetCustomerName: string;
      let targetSpaceId: string;
      let targetLang = item.preferredLanguage;
      let newBalance = 0;
      let magicLinkUrl: string | null = null;
      let catalogItemCount = 0;
      let action: 'created' | 'updated';

      if (item.mode === 'create') {
        const rawToken = generateMagicToken();
        const magicTokenHash = hashMagicToken(rawToken);
        const magicTokenEncrypted = encryptMagicToken(rawToken);
        magicLinkUrl = buildMagicLinkUrl(rawToken, baseUrl);

        const initialOpeningPaise =
          item.entryKind === 'opening_balance' ? signedOpeningPaise : 0;

        const created = await createCustomerWithOpeningBalance({
          shopId: session.shopId,
          name: item.name.trim(),
          phone: (item.phone ?? '').trim(),
          magicTokenHash,
          magicTokenEncrypted,
          openingBalancePaise: initialOpeningPaise,
          preferredLanguage: item.preferredLanguage,
          quickNote: noteSnippet || item.rawExcerpt?.trim() || undefined,
        });

        targetCustomerId = created.id;
        targetCustomerName = created.name;
        targetSpaceId = created.geniffySpaceId;
        targetLang = created.preferredLanguage;
        newBalance = created.cachedBalancePaise;
        action = 'created';
        createdCount += 1;
      } else {
        const targetId = item.existingCustomerId!;
        const existingRows = await db
          .select()
          .from(customers)
          .where(
            and(
              eq(customers.id, targetId),
              eq(customers.shopId, session.shopId),
            ),
          )
          .limit(1);

        const targetCustomer = existingRows[0];
        if (!targetCustomer) {
          throw new NotFoundError(`Customer "${item.name}" not found in your shop.`);
        }

        targetCustomerId = targetCustomer.id;
        targetCustomerName = targetCustomer.name;
        targetSpaceId = targetCustomer.geniffySpaceId;
        targetLang = item.preferredLanguage || targetCustomer.preferredLanguage;
        newBalance = targetCustomer.cachedBalancePaise;
        action = 'updated';
        updatedCount += 1;
      }

      if (item.entryKind === 'credit_order' && item.amountPaise > 0) {
        const orderRes = await createAndConfirmDiaryOrder({
          shopId: session.shopId,
          customerId: targetCustomerId,
          amountPaise: item.amountPaise,
          itemsSummary: item.itemsSummary,
          resolvedItems: item.resolvedItems,
          isDelivered: item.isDelivered,
        });
        if (orderRes) {
          newBalance = orderRes.newBalancePaise;
          catalogItemCount = orderRes.catalogItemCount;
        }
        if (action === 'updated' && noteSnippet) {
          await recordDiaryBalanceAdjustmentInLedger({
            shopId: session.shopId,
            customerId: targetCustomerId,
            deltaPaise: 0,
            note: 'Khata diary OCR note',
            quickNoteAppend: noteSnippet,
          });
        }
      } else if (item.entryKind === 'payment' && item.amountPaise > 0) {
        const paid = await recordPaymentInLedger({
          shopId: session.shopId,
          customerId: targetCustomerId,
          amountPaise: item.amountPaise,
          method: item.paymentMethod,
          note: noteSnippet || 'Khata diary OCR payment',
        });
        newBalance = paid.newBalancePaise;
      } else if (action === 'updated') {
        const deltaPaise =
          item.entryKind === 'opening_balance' ? signedOpeningPaise : 0;
        const adjusted = await recordDiaryBalanceAdjustmentInLedger({
          shopId: session.shopId,
          customerId: targetCustomerId,
          deltaPaise,
          note: noteSnippet || 'Khata diary OCR balance update',
          quickNoteAppend: noteSnippet || item.rawExcerpt || null,
        });
        newBalance = adjusted.newBalancePaise;
      }

      // Automate payment promise creation when diary note specifies a repayment date
      let promiseCreated = false;
      const promiseAmt =
        item.promisedAmountPaise && item.promisedAmountPaise > 0
          ? item.promisedAmountPaise
          : newBalance > 0
            ? newBalance
            : item.amountPaise;

      if (item.promisedDate && promiseAmt > 0) {
        await db.insert(paymentPromises).values({
          shopId: session.shopId,
          customerId: targetCustomerId,
          promisedAmountPaise: promiseAmt,
          promisedDate: item.promisedDate,
          status: 'open',
          note:
            item.notes?.trim() ||
            'Promised in physical khata diary (OCR import)',
        });
        promiseCreated = true;
        promisesCreatedCount += 1;
      }

      assertSpaceBelongsToCustomer(
        targetSpaceId,
        session.shopId,
        targetCustomerId,
      );

      const memoryText = buildDiaryMemoryText({
        customerName: targetCustomerName,
        preferredLanguage: targetLang,
        entryKind: item.entryKind,
        signedPaise:
          item.entryKind === 'opening_balance'
            ? signedOpeningPaise
            : item.amountPaise,
        itemsSummary: item.itemsSummary,
        resolvedItems: item.resolvedItems,
        promisedDate: item.promisedDate,
        promisedAmountPaise: promiseCreated ? promiseAmt : null,
        notes: item.notes,
        rawExcerpt: item.rawExcerpt,
      });

      const syncRes = await syncOrEnqueueAdd({
        shopId: session.shopId,
        customerId: targetCustomerId,
        spaceId: targetSpaceId,
        input: {
          title: `Khata OCR ${action === 'created' ? 'import' : 'update'} for ${targetCustomerName}`,
          text: memoryText,
          externalId: `khata-ocr-${targetCustomerId}-${randomUUID()}`,
          labels: { kind: 'khata_ocr' },
        },
        markLearning: true,
      });

      results.push({
        tempId: item.tempId,
        action,
        customerId: targetCustomerId,
        customerName: targetCustomerName,
        newBalancePaise: newBalance,
        magicLinkUrl,
        promiseCreated,
        catalogItemCount,
        memorySyncStatus: syncRes.memorySyncStatus,
      });
    }

    const payload: OcrCommitResponse = {
      ok: true,
      createdCount,
      updatedCount,
      skippedCount,
      promisesCreatedCount,
      results,
      requestId,
    };

    return jsonWithRequestId(payload, requestId, 200);
  },
);
