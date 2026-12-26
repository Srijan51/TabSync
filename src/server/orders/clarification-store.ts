import 'server-only';
import { randomUUID } from 'node:crypto';
import type {
  ClarificationAmbiguityType,
  ClarificationOptionDto,
  LanguageCode,
  OrderSource,
} from '../contracts';
import type { CustomerHabitRecord } from './clarification';

export interface StoredClarificationRecord {
  id: string;
  shopId: string;
  customerId: string;
  source: OrderSource;
  ambiguityType: ClarificationAmbiguityType;
  rawInputText: string;
  detectedLanguage: LanguageCode;
  questionText: string;
  optionsJson: ClarificationOptionDto[];
  attemptCount: number;
  status: 'pending' | 'answered' | 'dismissed' | 'expired';
  selectedOptionId: string | null;
  resultingOrderId: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface ClarificationStoreState {
  pending: Map<string, StoredClarificationRecord>;
  habits: Map<string, CustomerHabitRecord>;
  orderSourceNotes: Map<string, string>;
}

const globalForClarification = globalThis as unknown as {
  __tabsyncClarificationStore?: ClarificationStoreState;
};

function getStore(): ClarificationStoreState {
  if (!globalForClarification.__tabsyncClarificationStore) {
    globalForClarification.__tabsyncClarificationStore = {
      pending: new Map(),
      habits: new Map(),
      orderSourceNotes: new Map(),
    };
  }
  return globalForClarification.__tabsyncClarificationStore;
}

function habitKey(
  shopId: string,
  customerId: string,
  ambiguityType: ClarificationAmbiguityType,
): string {
  return `${shopId}:${customerId}:${ambiguityType}`;
}

export function expireAndDismissForCustomer(
  shopId: string,
  customerId: string,
  now = new Date(),
): void {
  const { pending } = getStore();
  for (const record of pending.values()) {
    if (record.shopId !== shopId || record.customerId !== customerId) {
      continue;
    }
    if (record.status === 'pending') {
      if (record.expiresAt.getTime() <= now.getTime()) {
        record.status = 'expired';
      } else {
        record.status = 'dismissed';
      }
      record.updatedAt = now;
    }
  }
}

export function findRecentAnsweredClarification(params: {
  shopId: string;
  customerId: string;
  ambiguityType: ClarificationAmbiguityType;
  now?: Date;
}): StoredClarificationRecord | null {
  const now = params.now ?? new Date();
  const { pending } = getStore();
  let latest: StoredClarificationRecord | null = null;

  for (const record of pending.values()) {
    if (
      record.shopId === params.shopId &&
      record.customerId === params.customerId &&
      record.ambiguityType === params.ambiguityType &&
      record.status === 'answered' &&
      record.expiresAt.getTime() > now.getTime()
    ) {
      if (!latest || record.updatedAt.getTime() > latest.updatedAt.getTime()) {
        latest = record;
      }
    }
  }
  return latest;
}

export function createPendingClarificationRecord(params: {
  shopId: string;
  customerId: string;
  source: OrderSource;
  ambiguityType: ClarificationAmbiguityType;
  rawInputText: string;
  detectedLanguage: LanguageCode;
  questionText: string;
  optionsJson: ClarificationOptionDto[];
  expiresAt: Date;
}): StoredClarificationRecord {
  const now = new Date();
  const record: StoredClarificationRecord = {
    id: randomUUID(),
    shopId: params.shopId,
    customerId: params.customerId,
    source: params.source,
    ambiguityType: params.ambiguityType,
    rawInputText: params.rawInputText,
    detectedLanguage: params.detectedLanguage,
    questionText: params.questionText,
    optionsJson: params.optionsJson,
    attemptCount: 1,
    status: 'pending',
    selectedOptionId: null,
    resultingOrderId: null,
    expiresAt: params.expiresAt,
    createdAt: now,
    updatedAt: now,
  };
  getStore().pending.set(record.id, record);
  return record;
}

export function getClarificationForCustomer(params: {
  clarificationId: string;
  shopId: string;
  customerId: string;
}): StoredClarificationRecord | null {
  const record = getStore().pending.get(params.clarificationId);
  if (!record) {
    return null;
  }
  if (
    record.shopId !== params.shopId ||
    record.customerId !== params.customerId
  ) {
    return null;
  }
  return record;
}

export function getStoredHabit(
  shopId: string,
  customerId: string,
  ambiguityType: ClarificationAmbiguityType,
): CustomerHabitRecord | null {
  return getStore().habits.get(habitKey(shopId, customerId, ambiguityType)) ?? null;
}

export function upsertStoredHabit(params: {
  shopId: string;
  customerId: string;
  ambiguityType: ClarificationAmbiguityType;
  preferredPatternKey: string;
  preferredLabel: string;
  consecutiveCount: number;
  lastChosenOrderId: string | null;
}): CustomerHabitRecord {
  const next: CustomerHabitRecord = {
    ambiguityType: params.ambiguityType,
    preferredPatternKey: params.preferredPatternKey,
    preferredLabel: params.preferredLabel,
    consecutiveCount: params.consecutiveCount,
    lastChosenOrderId: params.lastChosenOrderId,
  };
  getStore().habits.set(
    habitKey(params.shopId, params.customerId, params.ambiguityType),
    next,
  );
  return next;
}

export function setOrderSourceNote(orderId: string, note: string | null): void {
  if (!note) {
    return;
  }
  getStore().orderSourceNotes.set(orderId, note);
}

export function getOrderSourceNote(orderId: string): string | null {
  return getStore().orderSourceNotes.get(orderId) ?? null;
}

export function clearCustomerClarificationState(
  shopId: string,
  customerId: string,
  orderIds: ReadonlyArray<string> = [],
): void {
  const store = getStore();
  for (const [id, record] of store.pending.entries()) {
    if (record.shopId === shopId && record.customerId === customerId) {
      store.pending.delete(id);
    }
  }
  for (const key of store.habits.keys()) {
    if (key.startsWith(`${shopId}:${customerId}:`)) {
      store.habits.delete(key);
    }
  }
  for (const orderId of orderIds) {
    store.orderSourceNotes.delete(orderId);
  }
}
