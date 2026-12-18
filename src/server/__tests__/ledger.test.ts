import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  balanceRows: [{ total: 0 }],
  existingOrdersByKey: [] as Array<Record<string, unknown>>,
  targetOrders: [] as Array<Record<string, unknown>>,
  dbOrderItems: [] as Array<Record<string, unknown>>,
  existingPaymentsByKey: [] as Array<Record<string, unknown>>,
  targetPayments: [] as Array<Record<string, unknown>>,
  insertedLedger: [] as Array<Record<string, unknown>>,
  insertedPayments: [] as Array<Record<string, unknown>>,
  selectQueue: [] as Array<Array<Record<string, unknown>>>,
}));

vi.mock('../db/index', async () => {
  const schema = await import('../db/schema');
  const makeTx = () => ({
    execute: vi.fn(async () => [{ id: 'cust-1' }]),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => {
          const next = state.selectQueue.shift() ?? [];
          const result = Object.assign(Promise.resolve(next), {
            limit: vi.fn(async () => next),
          });
          return result;
        }),
      })),
    })),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn((vals: Record<string, unknown>) => {
        if (table === schema.ledgerEntries) {
          state.insertedLedger.push(vals);
        }
        if (table === schema.payments) {
          const row = {
            id: 'pay-1',
            recordedAt: new Date(),
            isUndone: false,
            undoneReason: null,
            undoneAt: null,
            ...vals,
          };
          state.insertedPayments.push(row);
          return {
            returning: vi.fn(async () => [row]),
          };
        }
        return {
          returning: vi.fn(async () => [{ id: 'rec-1', ...vals }]),
        };
      }),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() =>
          Object.assign(Promise.resolve([]), {
            returning: vi.fn(async () => []),
          }),
        ),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(async () => []),
    })),
  });

  return {
    ...schema,
    db: {
      transaction: vi.fn(async (cb: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        cb(makeTx()),
      ),
    },
  };
});

import {
  computeLineTotalPaise,
  computeOrderTotalPaise,
  confirmOrderInLedger,
  recordPaymentInLedger,
  undoPaymentInLedger,
} from '../db/ledger';
import {
  ConflictError,
  UnpricedItemsError,
  ValidationError,
  ZeroDueBlockedError,
} from '../errors';
import { draftPaymentReminder } from '../llm/reminder-drafter';

describe('Deterministic Integer-Paise Ledger Engine', () => {
  beforeEach(() => {
    state.selectQueue = [];
    state.insertedLedger = [];
    state.insertedPayments = [];
  });

  it('computes fractional quantities and totals in exact integer paise', () => {
    expect(computeLineTotalPaise(0.5, 6500)).toBe(3250);
    expect(computeLineTotalPaise(0.333, 10000)).toBe(3330);
    expect(computeOrderTotalPaise([{ lineTotalPaise: 3250 }, { lineTotalPaise: 12000 }])).toBe(
      15250,
    );
  });

  it('rejects non-positive quantities and non-integer/negative prices', () => {
    expect(() => computeLineTotalPaise(0, 5000)).toThrow(ValidationError);
    expect(() => computeLineTotalPaise(-1, 5000)).toThrow(ValidationError);
    expect(() => computeLineTotalPaise(1, -100)).toThrow(ValidationError);
    expect(() => computeLineTotalPaise(1, 12.5)).toThrow(ValidationError);
  });

  it('blocks confirming draft orders with unresolved unpriced items (422)', async () => {
    state.selectQueue = [
      // draft order lookup
      [{ id: 'order-1', shopId: 'shop-1', customerId: 'cust-1', status: 'draft', totalPaise: 0, rawInputText: 'special item' }],
      // order_items lookup
      [{ id: 'item-1', orderId: 'order-1', catalogItemId: null, itemName: 'Special', quantity: '1.000', unit: 'pcs', unitPricePaise: 0, lineTotalPaise: 0, isUnpriced: true }],
    ];

    await expect(
      confirmOrderInLedger({
        shopId: 'shop-1',
        customerId: 'cust-1',
        orderId: 'order-1',
      }),
    ).rejects.toThrow(UnpricedItemsError);
    expect(state.insertedLedger).toHaveLength(0);
  });

  it('replays Idempotency-Key on confirm without creating duplicate ledger entries', async () => {
    state.selectQueue = [
      // existing order matched by idempotencyKey
      [{ id: 'order-1', shopId: 'shop-1', customerId: 'cust-1', status: 'confirmed', totalPaise: 12000, rawInputText: '2 kg atta' }],
      // existing order items
      [{ id: 'item-1', catalogItemId: null, itemName: 'Atta', quantity: '2.000', unit: 'kg', unitPricePaise: 6000, lineTotalPaise: 12000, isUnpriced: false }],
      // customer balance lookup
      [{ cachedBalancePaise: 12000 }],
    ];

    const res = await confirmOrderInLedger({
      shopId: 'shop-1',
      customerId: 'cust-1',
      orderId: 'order-1',
      idempotencyKey: 'idem-confirm-1',
    });

    expect(res.replayed).toBe(true);
    expect(res.newBalancePaise).toBe(12000);
    expect(state.insertedLedger).toHaveLength(0);
  });

  it('blocks zero and negative payment amounts', async () => {
    await expect(
      recordPaymentInLedger({
        shopId: 'shop-1',
        customerId: 'cust-1',
        amountPaise: 0,
        method: 'cash',
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      recordPaymentInLedger({
        shopId: 'shop-1',
        customerId: 'cust-1',
        amountPaise: -500,
        method: 'upi',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('produces negative balance (Advance Credit) on overpayment', async () => {
    state.selectQueue = [
      // recomputeCustomerBalance SUM(delta_paise)
      [{ total: -5000 }],
    ];

    const res = await recordPaymentInLedger({
      shopId: 'shop-1',
      customerId: 'cust-1',
      amountPaise: 35000,
      method: 'upi',
      note: 'Advance credit',
    });

    expect(res.replayed).toBe(false);
    expect(res.newBalancePaise).toBe(-5000);
    expect(state.insertedLedger[0]?.deltaPaise).toBe(-35000);
  });

  it('blocks undoing a payment that is already undone (409 Conflict)', async () => {
    state.selectQueue = [
      [{ id: 'pay-1', customerId: 'cust-1' }],
      [{ id: 'pay-1', shopId: 'shop-1', customerId: 'cust-1', amountPaise: 5000, isUndone: true }],
    ];

    await expect(
      undoPaymentInLedger({
        shopId: 'shop-1',
        paymentId: 'pay-1',
        reason: 'Mistake',
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('blocks zero-due payment reminders and preserves exact ₹ figure in fallback', async () => {
    await expect(
      draftPaymentReminder({
        customerName: 'Ramesh',
        shopName: 'Maa Tara Store',
        amountPaise: 0,
        language: 'en',
      }),
    ).rejects.toThrow(ZeroDueBlockedError);

    const bnReminder = await draftPaymentReminder({
      customerName: 'Ananya',
      shopName: 'Maa Tara Store',
      amountPaise: 45050,
      language: 'bn',
      llmProvider: {
        providerName: 'gemini',
        async generateText() {
          // Simulate LLM altering the amount -> must fall back to deterministic template
          return 'Please pay ₹999';
        },
        async generateStructuredJson() {
          throw new Error('unused');
        },
      },
    });

    expect(bnReminder.reminderText).toContain('₹450.50');
    expect(bnReminder.language).toBe('bn');
  });
});
