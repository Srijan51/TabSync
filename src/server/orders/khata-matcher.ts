import 'server-only';
import type {
  CatalogItemDto,
  LanguageCode,
  OcrCatalogVerification,
  OcrExtractedCustomerDto,
  OcrMatchedCustomerDto,
  OcrResolvedItemDto,
} from '../contracts';
import { computeLineTotalPaise } from '../db/ledger';
import type { NormalizedOcrEntry } from '../llm/khata-ocr';
import { matchCatalogItem, resolveUnitAndQuantity } from '../llm/order-parser';

export interface ExistingCustomerLookupRecord {
  id: string;
  name: string;
  phone: string;
  balancePaise: number;
  preferredLanguage: LanguageCode;
}

function normalizePhoneDigits(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeName(raw: string): string {
  return raw
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n]!;
}

function areNamesLooselyCompatible(aRaw: string, bRaw: string): boolean {
  const aTokens = normalizeName(aRaw).split(' ').filter((t) => t.length >= 3);
  const bTokens = normalizeName(bRaw).split(' ').filter((t) => t.length >= 3);
  if (aTokens.length === 0 || bTokens.length === 0) {
    return false;
  }
  return aTokens.some((at) =>
    bTokens.some(
      (bt) => at === bt || (at.length >= 4 && bt.length >= 4 && levenshtein(at, bt) <= 2),
    ),
  );
}

function resolveItemsAgainstCatalog(
  entry: NormalizedOcrEntry,
  catalog: ReadonlyArray<CatalogItemDto>,
): {
  resolvedItems: OcrResolvedItemDto[];
  catalogTotalPaise: number;
  unmatchedCount: number;
} {
  if (entry.items.length === 0 || catalog.length === 0) {
    return {
      resolvedItems: [],
      catalogTotalPaise: 0,
      unmatchedCount: entry.items.length,
    };
  }

  let catalogTotalPaise = 0;
  let unmatchedCount = 0;

  const resolvedItems: OcrResolvedItemDto[] = entry.items.map((item) => {
    const matched = matchCatalogItem(item.itemQuery, catalog);
    if (!matched) {
      unmatchedCount += 1;
      return {
        catalogItemId: null,
        itemName: item.itemQuery,
        quantity: item.quantity,
        unit: item.unit,
        unitPricePaise: 0,
        lineTotalPaise: item.linePaise ?? 0,
        matchedCatalog: false,
        mismatchReason: `"${item.itemQuery}" not found in shop catalogue`,
      };
    }

    const unitRes = resolveUnitAndQuantity(
      item.quantity,
      item.unit,
      matched.defaultUnit,
    );

    if (!unitRes.matched) {
      unmatchedCount += 1;
      return {
        catalogItemId: matched.id,
        itemName: matched.canonicalName,
        quantity: item.quantity,
        unit: item.unit,
        unitPricePaise: 0,
        lineTotalPaise: item.linePaise ?? 0,
        matchedCatalog: false,
        mismatchReason: `Priced per ${matched.defaultUnit}, diary says "${item.unit}"`,
      };
    }

    const lineTotalPaise = computeLineTotalPaise(
      unitRes.quantity,
      matched.unitPricePaise,
    );
    catalogTotalPaise += lineTotalPaise;

    return {
      catalogItemId: matched.id,
      itemName: matched.canonicalName,
      quantity: unitRes.quantity,
      unit: unitRes.unit,
      unitPricePaise: matched.unitPricePaise,
      lineTotalPaise,
      matchedCatalog: true,
      mismatchReason: null,
    };
  });

  return { resolvedItems, catalogTotalPaise, unmatchedCount };
}

export function matchExtractedEntryToCustomer(
  entry: NormalizedOcrEntry,
  existingCustomers: ReadonlyArray<ExistingCustomerLookupRecord>,
  catalog: ReadonlyArray<CatalogItemDto> = [],
): OcrExtractedCustomerDto {
  const entryPhone = normalizePhoneDigits(entry.phone);
  const entryNameNorm = normalizeName(entry.name);

  let matched: OcrMatchedCustomerDto | null = null;
  let ambiguousNameMatches = false;

  // 1. Deterministic phone match (strongest)
  if (entryPhone.length >= 6) {
    const phoneHit = existingCustomers.find(
      (c) => normalizePhoneDigits(c.phone) === entryPhone,
    );
    if (phoneHit) {
      matched = {
        id: phoneHit.id,
        name: phoneHit.name,
        phone: phoneHit.phone,
        currentBalancePaise: phoneHit.balancePaise,
        preferredLanguage: phoneHit.preferredLanguage,
        matchType: 'phone',
      };
    }
  }

  // 2. Verified LLM customer ID hint (e.g. Bengali vs English spelling)
  if (!matched && entry.matchedCustomerIdHint) {
    const hintHit = existingCustomers.find(
      (c) => c.id === entry.matchedCustomerIdHint,
    );
    if (hintHit && areNamesLooselyCompatible(entry.name, hintHit.name)) {
      matched = {
        id: hintHit.id,
        name: hintHit.name,
        phone: hintHit.phone,
        currentBalancePaise: hintHit.balancePaise,
        preferredLanguage: hintHit.preferredLanguage,
        matchType: 'name',
      };
    }
  }

  // 3. Exact / subset token / fuzzy typo name match
  if (!matched && entryNameNorm) {
    const exactNameHits = existingCustomers.filter(
      (c) => normalizeName(c.name) === entryNameNorm,
    );
    if (exactNameHits.length === 1 && exactNameHits[0]) {
      const c = exactNameHits[0];
      matched = {
        id: c.id,
        name: c.name,
        phone: c.phone,
        currentBalancePaise: c.balancePaise,
        preferredLanguage: c.preferredLanguage,
        matchType: 'name',
      };
    } else if (exactNameHits.length > 1) {
      ambiguousNameMatches = true;
    } else {
      const entryTokens = entryNameNorm.split(' ').filter((t) => t.length >= 2);
      if (entryTokens.length > 0) {
        const subsetHits = existingCustomers.filter((c) => {
          const cNorm = normalizeName(c.name);
          return entryTokens.every((tok) => cNorm.includes(tok));
        });
        if (subsetHits.length === 1 && subsetHits[0]) {
          const c = subsetHits[0];
          matched = {
            id: c.id,
            name: c.name,
            phone: c.phone,
            currentBalancePaise: c.balancePaise,
            preferredLanguage: c.preferredLanguage,
            matchType: 'name',
          };
        } else if (subsetHits.length > 1) {
          ambiguousNameMatches = true;
        } else {
          const fuzzyHits = existingCustomers.filter((c) =>
            areNamesLooselyCompatible(entry.name, c.name),
          );
          if (fuzzyHits.length === 1 && fuzzyHits[0]) {
            const c = fuzzyHits[0];
            matched = {
              id: c.id,
              name: c.name,
              phone: c.phone,
              currentBalancePaise: c.balancePaise,
              preferredLanguage: c.preferredLanguage,
              matchType: 'fuzzy_name',
            };
          } else if (fuzzyHits.length > 1) {
            ambiguousNameMatches = true;
          }
        }
      }
    }
  }

  // 4. Deterministic catalog item verification & total check
  const { resolvedItems, catalogTotalPaise, unmatchedCount } =
    resolveItemsAgainstCatalog(entry, catalog);

  let effectiveEntryKind = entry.entryKind;
  let effectiveAmountPaise = entry.amountPaise;
  let catalogVerification: OcrCatalogVerification = 'not_applicable';
  let catalogVerificationNote: string | null = null;

  if (resolvedItems.length > 0) {
    if (unmatchedCount > 0) {
      catalogVerification = 'unrecognized_items';
      catalogVerificationNote = `${unmatchedCount} item(s) could not be matched to catalogue prices.`;
    } else if (effectiveAmountPaise === 0 && catalogTotalPaise > 0) {
      effectiveAmountPaise = catalogTotalPaise;
      if (effectiveEntryKind === 'opening_balance') {
        effectiveEntryKind = 'credit_order';
      }
      catalogVerification = 'auto_priced';
      catalogVerificationNote = `Auto-priced from shop catalogue: ₹${(catalogTotalPaise / 100).toFixed(2)}.`;
    } else if (
      catalogTotalPaise > 0 &&
      effectiveEntryKind !== 'payment' &&
      !(effectiveEntryKind === 'opening_balance' && entry.isAdvance)
    ) {
      const diffPaise = effectiveAmountPaise - catalogTotalPaise;
      if (Math.abs(diffPaise) <= 100) {
        catalogVerification = 'verified_exact';
        catalogVerificationNote = `Matches catalogue total (₹${(catalogTotalPaise / 100).toFixed(2)}).`;
      } else {
        catalogVerification = 'price_mismatch';
        const sign = diffPaise > 0 ? '+' : '-';
        catalogVerificationNote = `Diary ₹${(effectiveAmountPaise / 100).toFixed(0)} vs. catalogue ₹${(catalogTotalPaise / 100).toFixed(0)} (${sign}₹${(Math.abs(diffPaise) / 100).toFixed(0)} diff).`;
      }
    }
  }

  const reasons: string[] = [];
  if (entry.unclearReason) {
    reasons.push(entry.unclearReason);
  }
  if (entry.confidence !== 'high') {
    reasons.push(
      entry.confidence === 'low'
        ? 'Low handwriting confidence — verify details.'
        : 'Medium OCR confidence — double-check amount and spelling.',
    );
  }
  if (!matched && !entryPhone) {
    reasons.push('Phone number missing for new customer.');
  }
  if (matched && (matched.matchType === 'name' || matched.matchType === 'fuzzy_name')) {
    reasons.push(
      `Matched "${matched.name}" by name without phone — confirm customer identity.`,
    );
  }
  if (ambiguousNameMatches) {
    reasons.push('Multiple existing customers share this name — pick the right one.');
  }
  if (
    catalogVerification === 'price_mismatch' ||
    catalogVerification === 'unrecognized_items'
  ) {
    if (catalogVerificationNote) {
      reasons.push(catalogVerificationNote);
    }
  }

  const needsReview =
    entry.confidence !== 'high' ||
    Boolean(entry.unclearReason) ||
    (!matched && !entryPhone) ||
    matched?.matchType === 'name' ||
    matched?.matchType === 'fuzzy_name' ||
    ambiguousNameMatches ||
    catalogVerification === 'price_mismatch' ||
    catalogVerification === 'unrecognized_items';

  const autoApprovable = !needsReview;

  return {
    tempId: entry.tempId,
    name: entry.name,
    phone: entry.phone,
    preferredLanguage: entry.preferredLanguage,
    entryKind: effectiveEntryKind,
    amountPaise: effectiveAmountPaise,
    catalogTotalPaise,
    catalogVerification,
    catalogVerificationNote,
    isAdvance: entry.isAdvance,
    isDelivered: entry.isDelivered,
    promisedDate: entry.promisedDate,
    promisedAmountPaise: entry.promisedAmountPaise,
    itemsSummary: entry.itemsSummary,
    resolvedItems,
    notes: entry.notes,
    rawExcerpt: entry.rawExcerpt,
    confidence: entry.confidence,
    needsReview,
    autoApprovable,
    reviewReason: reasons[0] ?? null,
    matchedCustomer: matched,
  };
}
