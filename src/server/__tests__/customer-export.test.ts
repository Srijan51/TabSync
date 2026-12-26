import { describe, expect, it } from 'vitest';
import {
  buildCustomerExport,
  buildCustomerExportPreview,
  type CustomerExportInput,
} from '../customer-export/shape';

const now = new Date('2026-12-26T10:30:00.000Z');

const fixture: CustomerExportInput = {
  shopName: 'Demo Kirana',
  customer: {
    name: 'ঋতা',
    phone: '9000000000',
    preferredLanguage: 'bn',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
  },
  balancePaise: -1250,
  orders: [
    {
      id: 'database-order-id',
      status: 'cancelled',
      totalPaise: 124000,
      rawInputText: '৫ কেজি আটা',
      confirmedAt: new Date('2026-12-20T08:00:00.000Z'),
      deliveredAt: null,
      cancelledAt: new Date('2026-12-20T09:00:00.000Z'),
      createdAt: new Date('2026-12-20T07:00:00.000Z'),
      items: [
        {
          itemName: 'আটা',
          quantity: '5.000',
          unit: 'kg',
          unitPricePaise: 24800,
          lineTotalPaise: 124000,
        },
      ],
      revisions: [
        {
          previousTotalPaise: 120000,
          newTotalPaise: 124000,
          previousItemsSnapshot: [
            {
              itemName: 'আটা',
              quantity: '5.000',
              unit: 'kg',
              unitPricePaise: 24000,
              lineTotalPaise: 120000,
            },
          ],
          createdAt: new Date('2026-12-20T07:30:00.000Z'),
        },
      ],
    },
  ],
  payments: [
    {
      id: 'database-payment-id',
      orderId: 'database-order-id',
      amountPaise: 50000,
      method: 'cash',
      note: 'Paid in cash',
      isUndone: true,
      undoneAt: new Date('2026-12-21T11:00:00.000Z'),
      recordedAt: new Date('2026-12-20T11:00:00.000Z'),
    },
  ],
  promises: [
    {
      promisedAmountPaise: 30000,
      paidAmountPaise: 10000,
      promisedDate: '2026-12-27',
      status: 'partly_kept',
      rescheduleCount: 0,
      createdAt: new Date('2026-12-20T12:00:00.000Z'),
    },
  ],
  ledgerEntries: [
    {
      entryType: 'opening_balance',
      deltaPaise: 1250,
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
    },
  ],
  memory: {
    status: 'partial',
    historyIncomplete: false,
    notes: [
      {
        memoryId: 99,
        text: 'Usually orders আটা on Saturday.',
        date: '2026-12-23',
        source: 'chat_choice',
        corrected: true,
        history: [{ text: 'Usually orders rice.', date: '2026-12-10' }],
      },
    ],
    events: [],
    habits: [],
    intentions: [],
  },
};

describe('customer data export shaping', () => {
  it('exports only the supplied customer facts and preserves Bengali and history', () => {
    const result = buildCustomerExport(fixture, now);
    const serialized = JSON.stringify(result);

    expect(result.customer).toMatchObject({
      name: 'ঋতা',
      language: 'bn',
      created_at: '2026-12-01',
    });
    expect(result.balance).toMatchObject({
      amount_due: 0,
      advance: 12.5,
      amount_due_paise: 0,
      advance_paise: 1250,
      currency: 'INR',
      as_of: '2026-12-26',
    });
    expect(result.orders[0]).toMatchObject({
      id: 'order_1',
      status: 'cancelled',
      total_paise: 124000,
      items: [{ name: 'আটা', quantity: 5 }],
      history: [{ previous_total_paise: 120000, new_total_paise: 124000 }],
    });
    expect(result.payments[0]).toMatchObject({
      id: 'payment_1',
      status: 'undone',
      related_order: 'order_1',
    });
    expect(result.promises[0]).toMatchObject({
      promised_date: '2026-12-27',
      status: 'partly_kept',
    });
    expect(result.ledger_history[0]?.source).toBe('paper_diary_import');
    expect(result.memory_notes[0]).toMatchObject({
      text: 'Usually orders আটা on Saturday.',
      source: 'chat_choice',
      corrected: true,
      history: [{ text: 'Usually orders rice.', date: '2026-12-10' }],
    });
    expect(serialized).toContain('আটা');
    expect(serialized).not.toContain('database-order-id');
    expect(serialized).not.toContain('payment_pattern');
    expect(serialized).not.toContain('owner_override');
  });

  it('previews deterministic counts and recent ledger facts', () => {
    const preview = buildCustomerExportPreview({
      customerName: fixture.customer.name,
      balancePaise: fixture.balancePaise,
      orders: fixture.orders,
      payments: fixture.payments,
      promises: fixture.promises,
      memory: fixture.memory,
    });

    expect(preview.counts).toEqual({
      orders: 1,
      payments: 1,
      promises: 1,
      memoryNotes: 1,
    });
    expect(preview.largeExport).toBe(false);
    expect(preview.memoryHistoryIncomplete).toBe(false);
    expect(preview.recentPayments[0]?.status).toBe('undone');
    expect(preview.memoryNotes[0]?.memoryId).toBe(99);
  });
});
