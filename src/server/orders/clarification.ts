import 'server-only';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import type {
  CatalogItemDto,
  ClarificationAmbiguityType,
  ClarificationOptionDto,
  LanguageCode,
  OrderItemDto,
} from '../contracts';
import {
  db,
  orderItems,
  orders,
} from '../db';
import { computeLineTotalPaise } from '../db/ledger';
import { getStoredHabit } from './clarification-store';

export const MAX_ORDER_CANDIDATES = 2; // Suggest up to 2 days/orders; never cramp with multiple days
export const MAX_VARIANT_CANDIDATES = 3;
export const HABIT_THRESHOLD = 3;
export const CLARIFICATION_TTL_MS = 30 * 60 * 1000;

export interface CandidateOrderItem {
  catalogItemId: string | null;
  itemName: string;
  quantity: number;
  unit: string;
  unitPricePaise: number;
}

export interface CandidateOrderRecord {
  kind: 'order';
  orderId: string;
  createdAt: Date;
  istDayKey: string; // YYYY-MM-DD in Asia/Kolkata
  dateLabel: string; // e.g., "Sat 20 Dec"
  totalPaise: number;
  items: CandidateOrderItem[];
  hasUnavailableItems: boolean;
  patternKey: string;
}

export interface CandidateVariantRecord {
  kind: 'catalog_item';
  catalogItemId: string;
  itemName: string;
  defaultUnit: string;
  unitPricePaise: number;
  requestedQuery: string;
  requestedQuantity: number;
  requestedUnit: string | null;
  patternKey: string;
}

export type ClarificationCandidate = CandidateOrderRecord | CandidateVariantRecord;

export interface CustomerHabitRecord {
  ambiguityType: ClarificationAmbiguityType;
  preferredPatternKey: string;
  preferredLabel: string;
  consecutiveCount: number;
  lastChosenOrderId: string | null;
}

export interface AmbiguityDecision {
  status: 'no_history' | 'clear' | 'habit_shortcut' | 'ambiguous';
  chosenCandidate?: ClarificationCandidate;
  candidates: ClarificationCandidate[];
  reason: string;
}

const REPEAT_INTENT_REGEX =
  /(?:same\s+as|just\s+like\s+(?:before|earlier|always|last\s+time|last\s+order|previous|usual)|like\s+(?:before|earlier|last\s+time)|as\s+usual|the\s+usual|usual(?:\s+(?:order|items|groceries|stuff|list|basket|things|one))?|regular(?:\s+(?:order|items|groceries|stuff|list|basket|things|one))?|repeat(?:\s+(?:my|the|last|previous|old|earlier|that|this)?\s*(?:order|list|basket|items|one)?)?|ditto|(?:previous|prior|earlier|last|past|old|former)\s*(?:order|time|delivery|visit|list|basket|items|one|groceries)|same\s*(?:order|items|stuff|list|basket|things|one|again|to\s+same)|what\s+i\s+(?:got|ordered|bought|took)\s+(?:earlier|before|last\s+time|previously)|ager\s*motoi?|agermoto|ager\s*(?:bar|barer|order|list|ta)|agerta|purono\s*(?:order|list|ta)|sediner\s*(?:order|ta)|\b(?:previous|usual|repeat|ditto)\b|আগের\s*(?:মতোই|মতো|মত|বার|বারের|অর্ডার|লিস্ট|জিনিস|টা)|আগে\s*যা\s*(?:নিয়েছিলাম|নিতাম|অর্ডার\s*করেছিলাম)|গত\s*বারের|গতবারের|পুরনো\s*(?:অর্ডার|লিস্ট|টা)|পূর্বের\s*(?:অর্ডার|লিস্ট)|সেম(?:\s*টু\s*সেম)?)/i;

const TIME_WINDOW_REGEX =
  /(?:last|past|this|earlier|গত|এই|pichle|ei)\s*(?:week|month|few\s*days|soptah|soptahe|সপ্তাহ|মাস)\b|(?:গত\s*সপ্তাহ|এই\s*সপ্তাহ|গত\s*মাস|ei\s*soptahe)/i;

const EXPLICIT_DATE_OR_DAY_REGEX =
  /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thurs|fri|sat|sun)\b|\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b|(সোমবার|মঙ্গলবার|বুধবার|বৃহস্পতিবার|শুক্রবার|শনিবার|রবিবার)/i;

const BANGLISH_HINT_REGEX =
  /\b(ager|agerta|agermoto|moto|ar|aar|khata|chal|dudh|doodh|tel|sorsher|dal|chini|nun|lobon|aata|dim|biskut|prothom|ditiyo|porer|kon|soptah|soptahe|purono|barer|bar|sediner|dao|din|pathao|sathe|lagbe)\b/i;

const PURE_REPEAT_FILLER_REGEX =
  /\b(?:please|pls|plz|give|send|make|place|do|want|need|get|same|as|the|my|me|this|that|order|orders|list|basket|items|stuff|things|again|just|for|to|of|only|one|ta|dao|din|pathao|korun|koro|chai|lagbe)\b|(?:দয়া করে|দিন|দাও|পাঠাও|করুন|চাই|লাগবে|অর্ডার|লিস্ট|জিনিস|টা|একটা|এর)/gi;

export function detectLanguageHint(text: string): LanguageCode {
  if (/[\u0980-\u09FF]/.test(text)) {
    return 'bn';
  }
  if (BANGLISH_HINT_REGEX.test(text)) {
    return 'banglish';
  }
  return 'en';
}

export function hasRepeatIntent(text: string): boolean {
  return REPEAT_INTENT_REGEX.test(text) || TIME_WINDOW_REGEX.test(text);
}

/**
 * Checks whether the message contains only a repeat phrase (no extra "+ 2 kg atta" delta).
 */
export function isPureRepeatPhrase(text: string): boolean {
  const stripped = text
    .normalize('NFC')
    .toLowerCase()
    .replace(new RegExp(TIME_WINDOW_REGEX.source, 'gi'), ' ')
    .replace(new RegExp(REPEAT_INTENT_REGEX.source, 'gi'), ' ')
    .replace(PURE_REPEAT_FILLER_REGEX, ' ')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '')
    .trim();
  return stripped.length === 0;
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatIstDayKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatIstShortDateLabel(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).formatToParts(date);

  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  return [weekday, day, month].filter(Boolean).join(' ');
}

const VARIANT_STOP_WORDS =
  /^(?:\d+|kg|kgs|kilo|g|gm|gms|gram|l|ltr|litre|liter|ml|pc|pcs|packet|pack|bottle|dozen|plus|and|add|with|need|want|give|send|for|sathe|aar|dao|din|order|previous|repeat|same|usual)$/i;

export function detectVariantMatches(
  rawInputText: string,
  catalog: ReadonlyArray<CatalogItemDto>,
): { variantMatches: CatalogItemDto[]; variantQuery: string } | null {
  const normInput = normalizeText(rawInputText);
  if (!normInput) {
    return null;
  }

  const activeCatalog = catalog.filter((c) => c.isActive);
  const exactCanonicalMatches = activeCatalog.filter((c) =>
    normInput.includes(normalizeText(c.canonicalName)),
  );
  if (exactCanonicalMatches.length === 1) {
    return null;
  }

  const inputTokens = normInput.split(' ').filter((t) => t.length >= 3);
  for (const token of inputTokens) {
    if (VARIANT_STOP_WORDS.test(token)) {
      continue;
    }
    const matchingItems = activeCatalog.filter((item) => {
      const aliasMatched = item.aliases.some((a) => {
        const normAlias = normalizeText(a);
        return (
          normAlias === token || normAlias.split(' ').includes(token)
        );
      });
      const nameTokens = normalizeText(item.canonicalName).split(' ');
      return aliasMatched || nameTokens.includes(token);
    });
    if (matchingItems.length >= 2) {
      return {
        variantMatches: matchingItems.slice(0, MAX_VARIANT_CANDIDATES),
        variantQuery: token,
      };
    }
  }

  return null;
}

export function detectAmbiguityIntent(
  rawInputText: string,
  catalog: ReadonlyArray<CatalogItemDto>,
): {
  ambiguityType: ClarificationAmbiguityType;
  variantMatches?: CatalogItemDto[];
  variantQuery?: string;
} | null {
  const trimmed = rawInputText.trim();
  if (!trimmed) {
    return null;
  }

  // If the customer already named a weekday or calendar date, treat it as clear.
  if (EXPLICIT_DATE_OR_DAY_REGEX.test(trimmed)) {
    return null;
  }

  if (TIME_WINDOW_REGEX.test(trimmed)) {
    return { ambiguityType: 'time_window' };
  }

  if (REPEAT_INTENT_REGEX.test(trimmed)) {
    return { ambiguityType: 'past_order' };
  }

  const variantMatch = detectVariantMatches(trimmed, catalog);
  if (variantMatch) {
    return {
      ambiguityType: 'item_variant',
      variantMatches: variantMatch.variantMatches,
      variantQuery: variantMatch.variantQuery,
    };
  }

  return null;
}

function buildOrderSignature(items: ReadonlyArray<CandidateOrderItem>): string {
  return items
    .map((i) => `${i.catalogItemId ?? normalizeText(i.itemName)}:${i.quantity}:${i.unit}`)
    .sort()
    .join('|');
}

export function areOrderCandidatesNearlyIdentical(
  a: CandidateOrderRecord,
  b: CandidateOrderRecord,
): boolean {
  const keysA = a.items
    .map((i) => i.catalogItemId ?? normalizeText(i.itemName))
    .sort();
  const keysB = b.items
    .map((i) => i.catalogItemId ?? normalizeText(i.itemName))
    .sort();

  if (keysA.length !== keysB.length) {
    return false;
  }
  for (let i = 0; i < keysA.length; i += 1) {
    if (keysA[i] !== keysB[i]) {
      return false;
    }
  }

  const maxTotal = Math.max(a.totalPaise, b.totalPaise);
  if (maxTotal === 0) {
    return true;
  }
  return Math.abs(a.totalPaise - b.totalPaise) <= maxTotal * 0.1;
}

/**
 * Selects up to 2 distinct days of orders (never cramping with 3+ days),
 * preferring the most recent order day plus the most distinct/largest other day.
 */
export function selectUpToTwoOrderDays(
  ordersDesc: ReadonlyArray<Omit<CandidateOrderRecord, 'patternKey'>>,
): CandidateOrderRecord[] {
  if (ordersDesc.length === 0) {
    return [];
  }

  const byDay = new Map<string, Omit<CandidateOrderRecord, 'patternKey'>>();
  for (const order of ordersDesc) {
    if (!byDay.has(order.istDayKey)) {
      byDay.set(order.istDayKey, order);
    }
  }

  const distinctDayOrders = Array.from(byDay.values());
  let picked: Array<Omit<CandidateOrderRecord, 'patternKey'>>;

  if (distinctDayOrders.length >= 2) {
    const mostRecent = distinctDayOrders[0]!;
    // Pick the other distinct day that maximizes item/total contrast with mostRecent
    let bestOther = distinctDayOrders[1]!;
    let bestDiff = Math.abs(mostRecent.totalPaise - bestOther.totalPaise);
    for (let i = 2; i < distinctDayOrders.length; i += 1) {
      const cand = distinctDayOrders[i]!;
      const diff = Math.abs(mostRecent.totalPaise - cand.totalPaise);
      if (diff > bestDiff) {
        bestDiff = diff;
        bestOther = cand;
      }
    }
    picked = [mostRecent, bestOther];
  } else {
    // Only one calendar day in history: check if there are 2 distinct orders on that same day
    const first = ordersDesc[0]!;
    const secondDifferent = ordersDesc.find(
      (o) =>
        o.orderId !== first.orderId &&
        buildOrderSignature(o.items) !== buildOrderSignature(first.items),
    );
    picked = secondDifferent ? [first, secondDifferent] : [first];
  }

  // Assign stable pattern keys so 3 consistent choices build a recognizable habit
  if (picked.length === 1) {
    return [{ ...picked[0]!, patternKey: 'most_recent' }];
  }

  const first = picked[0]!;
  const second = picked[1]!;
  const maxTotal = Math.max(first.totalPaise, second.totalPaise);
  const minTotal = Math.min(first.totalPaise, second.totalPaise);

  return picked.map((cand, idx) => {
    let patternKey: string;
    if (maxTotal !== minTotal) {
      patternKey =
        cand.totalPaise === maxTotal ? 'biggest_recent' : 'smallest_recent';
    } else {
      patternKey = idx === 0 ? 'most_recent' : 'older_recent';
    }
    return {
      ...cand,
      patternKey,
    };
  });
}

/**
 * Pure ambiguity decision function (no I/O).
 */
export function isAmbiguous(params: {
  ambiguityType: ClarificationAmbiguityType;
  candidates: ReadonlyArray<ClarificationCandidate>;
  habit: CustomerHabitRecord | null;
  memoryOnline: boolean;
}): AmbiguityDecision {
  const { ambiguityType, candidates, habit, memoryOnline } = params;

  if (candidates.length === 0) {
    return {
      status: 'no_history',
      candidates: [],
      reason: 'no_candidates',
    };
  }

  if (candidates.length === 1) {
    return {
      status: 'clear',
      chosenCandidate: candidates[0],
      candidates: [candidates[0]!],
      reason: 'single_candidate',
    };
  }

  if (
    ambiguityType !== 'item_variant' &&
    candidates[0]?.kind === 'order' &&
    candidates[1]?.kind === 'order' &&
    areOrderCandidatesNearlyIdentical(candidates[0], candidates[1])
  ) {
    return {
      status: 'clear',
      chosenCandidate: candidates[0],
      candidates: [candidates[0]],
      reason: 'nearly_identical_candidates',
    };
  }

  // Habit shortcut: requires >= 3 consistent choices AND Geniffy memory online.
  // When memory service is offline, habit shortcuts are skipped so it asks cleanly.
  if (
    memoryOnline &&
    habit &&
    habit.ambiguityType === ambiguityType &&
    habit.consecutiveCount >= HABIT_THRESHOLD
  ) {
    const matched = candidates.find(
      (c) => c.patternKey === habit.preferredPatternKey,
    );
    if (matched) {
      return {
        status: 'habit_shortcut',
        chosenCandidate: matched,
        candidates: [...candidates],
        reason: 'confident_habit',
      };
    }
  }

  const cap =
    ambiguityType === 'item_variant'
      ? MAX_VARIANT_CANDIDATES
      : MAX_ORDER_CANDIDATES;

  return {
    status: 'ambiguous',
    candidates: candidates.slice(0, cap),
    reason: 'multiple_distinct_candidates',
  };
}

export function candidateToOptionDto(
  candidate: ClarificationCandidate,
  index: number,
): ClarificationOptionDto {
  if (candidate.kind === 'order') {
    const keyItems = candidate.items
      .slice(0, 3)
      .map((i) => `${i.itemName} ${i.quantity} ${i.unit}`)
      .join(', ');
    const extraCount = candidate.items.length - 3;
    const summary =
      extraCount > 0 ? `${keyItems} +${extraCount} more` : keyItems;

    return {
      optionId: `opt-order-${candidate.orderId}`,
      kind: 'order',
      orderId: candidate.orderId,
      catalogItemId: null,
      title: `${candidate.dateLabel} order`,
      dateLabel: candidate.dateLabel,
      keyItemsSummary: summary || 'Previous order',
      totalPaise: candidate.totalPaise,
      patternKey: candidate.patternKey,
      hasUnavailableItems: candidate.hasUnavailableItems,
    };
  }

  return {
    optionId: `opt-item-${candidate.catalogItemId}-${index + 1}`,
    kind: 'catalog_item',
    orderId: null,
    catalogItemId: candidate.catalogItemId,
    title: candidate.itemName,
    dateLabel: candidate.itemName,
    keyItemsSummary: `₹${(candidate.unitPricePaise / 100).toFixed(0)} / ${candidate.defaultUnit}`,
    totalPaise: candidate.unitPricePaise,
    patternKey: candidate.patternKey,
    hasUnavailableItems: false,
  };
}

export function matchFreeTextOption(
  freeText: string,
  options: ReadonlyArray<ClarificationOptionDto>,
): ClarificationOptionDto | null {
  const norm = normalizeText(freeText);
  if (!norm || options.length === 0) {
    return null;
  }

  // Ordinal matches (English + Bengali + Banglish)
  if (
    /^(1|1st|first|one|prothom|prothomta|প্রথম|প্রথমটা)$/i.test(norm) ||
    /\b(first one|1st one|prothom ta)\b/i.test(norm) ||
    /(প্রথমটা|প্রথম টা)/.test(norm)
  ) {
    return options[0] ?? null;
  }
  if (
    options.length >= 2 &&
    (/^(2|2nd|second|two|ditiyo|ditiyota|দ্বিতীয়|দ্বিতীয়টা|porer|porerta|পরেরটা)$/i.test(
      norm,
    ) ||
      /\b(second one|2nd one|ditiyo ta|porer ta)\b/i.test(norm) ||
      /(দ্বিতীয়টা|দ্বিতীয় টা|পরেরটা|পরের টা)/.test(norm))
  ) {
    return options[1] ?? null;
  }
  if (
    options.length >= 3 &&
    (/^(3|3rd|third|three|tritiyo|তৃতীয়|তৃতীয়টা)$/i.test(norm) ||
      /(তৃতীয়টা|তৃতীয় টা)/.test(norm))
  ) {
    return options[2] ?? null;
  }

  // Size / amount hints for order candidates
  if (/\b(big|bigger|large|largest|boro|বড়)\b/i.test(norm)) {
    return [...options].sort((a, b) => b.totalPaise - a.totalPaise)[0] ?? null;
  }
  if (/\b(small|smaller|top up|topup|little|choto|ছোট)\b/i.test(norm)) {
    return [...options].sort((a, b) => a.totalPaise - b.totalPaise)[0] ?? null;
  }

  // Token overlap against dateLabel, title, and keyItemsSummary
  const tokens = norm.split(' ').filter((t) => t.length >= 2 && t !== 'one');
  const weekdayMap: Record<string, string[]> = {
    sat: ['sat', 'saturday', 'শনি', 'শনিবার'],
    sun: ['sun', 'sunday', 'রবি', 'রবিবার'],
    mon: ['mon', 'monday', 'সোম', 'সোমবার'],
    tue: ['tue', 'tues', 'tuesday', 'মঙ্গল', 'মঙ্গলবার'],
    wed: ['wed', 'wednesday', 'বুধ', 'বুধবার'],
    thu: ['thu', 'thurs', 'thursday', 'বৃহঃ', 'বৃহস্পতিবার'],
    fri: ['fri', 'friday', 'শুক্র', 'শুক্রবার'],
  };

  let bestOption: ClarificationOptionDto | null = null;
  let bestScore = 0;
  let tied = false;

  for (const opt of options) {
    const haystack = normalizeText(
      `${opt.title} ${opt.dateLabel} ${opt.keyItemsSummary}`,
    );
    let score = 0;

    for (const tok of tokens) {
      if (haystack.includes(tok)) {
        score += 2;
      } else {
        for (const synonyms of Object.values(weekdayMap)) {
          if (
            synonyms.includes(tok) &&
            synonyms.some((syn) => haystack.includes(syn))
          ) {
            score += 3;
          }
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestOption = opt;
      tied = false;
    } else if (score > 0 && score === bestScore) {
      tied = true;
    }
  }

  return bestScore > 0 && !tied ? bestOption : null;
}

/**
 * Loads order candidates from DB strictly scoped to (shopId, customerId) for a given ambiguityType.
 */
export async function findOrderCandidates(params: {
  shopId: string;
  customerId: string;
  ambiguityType: 'past_order' | 'time_window';
  catalog: ReadonlyArray<CatalogItemDto>;
}): Promise<{
  ambiguityType: ClarificationAmbiguityType;
  candidates: ClarificationCandidate[];
}> {
  const recentOrderRows = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.shopId, params.shopId),
        eq(orders.customerId, params.customerId),
        ne(orders.status, 'draft'),
        ne(orders.status, 'cancelled'),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(12);

  if (recentOrderRows.length === 0) {
    return {
      ambiguityType: params.ambiguityType,
      candidates: [],
    };
  }

  const windowStartMs = Date.now() - 8 * 86_400_000;
  const filteredRows =
    params.ambiguityType === 'time_window'
      ? recentOrderRows.filter((o) => o.createdAt.getTime() >= windowStartMs)
      : recentOrderRows;

  const effectiveRows =
    filteredRows.length > 0 ? filteredRows : recentOrderRows;

  const orderIds = effectiveRows.map((o) => o.id);
  const itemRows = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds));

  const catalogById = new Map(params.catalog.map((c) => [c.id, c]));
  const itemsByOrder = new Map<string, CandidateOrderItem[]>();
  const unavailableByOrder = new Map<string, boolean>();

  for (const row of itemRows) {
    const activeCat = row.catalogItemId
      ? catalogById.get(row.catalogItemId)
      : undefined;
    const isUnavailable =
      !activeCat || !activeCat.isActive || activeCat.unitPricePaise <= 0;
    if (isUnavailable) {
      unavailableByOrder.set(row.orderId, true);
    }

    const list = itemsByOrder.get(row.orderId) ?? [];
    list.push({
      catalogItemId: activeCat ? activeCat.id : row.catalogItemId,
      itemName: activeCat ? activeCat.canonicalName : row.itemName,
      quantity: Number(row.quantity),
      unit: activeCat ? activeCat.defaultUnit : row.unit,
      unitPricePaise: activeCat ? activeCat.unitPricePaise : 0,
    });
    itemsByOrder.set(row.orderId, list);
  }

  const rawCandidates: Array<Omit<CandidateOrderRecord, 'patternKey'>> =
    effectiveRows
      .filter((o) => (itemsByOrder.get(o.id)?.length ?? 0) > 0)
      .map((o) => {
        const items = itemsByOrder.get(o.id) ?? [];
        const liveTotal = items.reduce(
          (sum, it) =>
            sum +
            (it.unitPricePaise > 0
              ? computeLineTotalPaise(it.quantity, it.unitPricePaise)
              : 0),
          0,
        );
        return {
          kind: 'order' as const,
          orderId: o.id,
          createdAt: o.createdAt,
          istDayKey: formatIstDayKey(o.createdAt),
          dateLabel: formatIstShortDateLabel(o.createdAt),
          totalPaise: liveTotal > 0 ? liveTotal : o.totalPaise,
          items,
          hasUnavailableItems: unavailableByOrder.get(o.id) ?? false,
        };
      });

  const selected = selectUpToTwoOrderDays(rawCandidates);

  return {
    ambiguityType: params.ambiguityType,
    candidates: selected,
  };
}

export function buildVariantCandidates(
  variantMatches: ReadonlyArray<CatalogItemDto>,
  variantQuery: string,
): CandidateVariantRecord[] {
  return variantMatches.slice(0, MAX_VARIANT_CANDIDATES).map((item) => ({
    kind: 'catalog_item',
    catalogItemId: item.id,
    itemName: item.canonicalName,
    defaultUnit: item.defaultUnit,
    unitPricePaise: item.unitPricePaise,
    requestedQuery: variantQuery,
    requestedQuantity: 1,
    requestedUnit: item.defaultUnit,
    patternKey: `item:${item.id}`,
  }));
}

/**
 * Loads DB candidates strictly scoped to (shopId, customerId).
 */
export async function findCandidates(params: {
  shopId: string;
  customerId: string;
  rawInputText: string;
  catalog: ReadonlyArray<CatalogItemDto>;
}): Promise<{
  ambiguityType: ClarificationAmbiguityType;
  candidates: ClarificationCandidate[];
  variantQuery?: string;
} | null> {
  const intent = detectAmbiguityIntent(params.rawInputText, params.catalog);
  if (!intent) {
    return null;
  }

  if (intent.ambiguityType === 'item_variant' && intent.variantMatches) {
    return {
      ambiguityType: 'item_variant',
      candidates: buildVariantCandidates(
        intent.variantMatches,
        intent.variantQuery ?? '',
      ),
      variantQuery: intent.variantQuery,
    };
  }

  return findOrderCandidates({
    shopId: params.shopId,
    customerId: params.customerId,
    ambiguityType:
      intent.ambiguityType === 'time_window' ? 'time_window' : 'past_order',
    catalog: params.catalog,
  });
}

export async function loadCustomerHabit(
  shopId: string,
  customerId: string,
  ambiguityType: ClarificationAmbiguityType,
): Promise<CustomerHabitRecord | null> {
  return getStoredHabit(shopId, customerId, ambiguityType);
}

export async function buildItemsFromOrderId(params: {
  shopId: string;
  customerId: string;
  orderId: string;
  catalog: ReadonlyArray<CatalogItemDto>;
}): Promise<{ items: OrderItemDto[]; hasUnavailableItems: boolean }> {
  const orderRows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.id, params.orderId),
        eq(orders.shopId, params.shopId),
        eq(orders.customerId, params.customerId),
      ),
    )
    .limit(1);

  if (!orderRows[0]) {
    return { items: [], hasUnavailableItems: false };
  }

  const itemRows = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, params.orderId));

  const catalogById = new Map(params.catalog.map((c) => [c.id, c]));
  let hasUnavailableItems = false;

  const built: OrderItemDto[] = itemRows.map((row, idx) => {
    const activeCat = row.catalogItemId
      ? catalogById.get(row.catalogItemId)
      : undefined;
    const qty = Number(row.quantity);
    if (!activeCat || !activeCat.isActive || activeCat.unitPricePaise <= 0) {
      hasUnavailableItems = true;
      return {
        id: `clarified-item-${idx + 1}`,
        catalogItemId: null,
        itemName: row.itemName,
        quantity: qty,
        unit: row.unit,
        unitPricePaise: 0,
        lineTotalPaise: 0,
        isUnpriced: true,
        ambiguityNote: 'Item unavailable or price changed — please set price',
      };
    }

    return {
      id: `clarified-item-${idx + 1}`,
      catalogItemId: activeCat.id,
      itemName: activeCat.canonicalName,
      quantity: qty,
      unit: activeCat.defaultUnit,
      unitPricePaise: activeCat.unitPricePaise,
      lineTotalPaise: computeLineTotalPaise(qty, activeCat.unitPricePaise),
      isUnpriced: false,
    };
  });

  return { items: built, hasUnavailableItems };
}
