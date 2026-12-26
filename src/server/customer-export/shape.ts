import type { CustomerMemoryExport } from '@/memory/operations';

export interface CustomerExportInput {
  shopName: string;
  customer: {
    name: string;
    phone: string;
    preferredLanguage: string;
    createdAt: Date;
  };
  balancePaise: number;
  orders: Array<{
    id: string;
    status: string;
    totalPaise: number;
    rawInputText: string;
    confirmedAt: Date | null;
    deliveredAt: Date | null;
    cancelledAt: Date | null;
    createdAt: Date;
    items: Array<{
      itemName: string;
      quantity: string;
      unit: string;
      unitPricePaise: number;
      lineTotalPaise: number;
    }>;
    revisions: Array<{
      previousTotalPaise: number;
      newTotalPaise: number;
      previousItemsSnapshot: Array<{
        itemName: string;
        quantity: string;
        unit: string;
        unitPricePaise: number;
        lineTotalPaise: number;
      }>;
      createdAt: Date;
    }>;
  }>;
  payments: Array<{
    id: string;
    orderId: string | null;
    amountPaise: number;
    method: string;
    note: string | null;
    isUndone: boolean;
    undoneAt: Date | null;
    recordedAt: Date;
  }>;
  promises: Array<{
    promisedAmountPaise: number;
    paidAmountPaise: number;
    promisedDate: string;
    status: string;
    rescheduleCount: number;
    createdAt: Date;
  }>;
  ledgerEntries: Array<{
    entryType: string;
    deltaPaise: number;
    createdAt: Date;
  }>;
  memory: CustomerMemoryExport;
}

function localDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function isoDate(date: Date | null): string | null {
  return date?.toISOString() ?? null;
}

function snapshotItems(
  items: CustomerExportInput['orders'][number]['revisions'][number]['previousItemsSnapshot'],
) {
  return items.map((item) => ({
    name: item.itemName,
    quantity: Number(item.quantity),
    unit: item.unit,
    unit_price_paise: item.unitPricePaise,
    line_total_paise: item.lineTotalPaise,
  }));
}

const LARGE_EXPORT_RECORD_THRESHOLD = 500;

export function buildCustomerExport(
  input: CustomerExportInput,
  exportedAt = new Date(),
) {
  const orderReferences = new Map(
    input.orders.map((order, index) => [order.id, `order_${index + 1}`]),
  );
  const paymentReferences = new Map(
    input.payments.map((payment, index) => [payment.id, `payment_${index + 1}`]),
  );

  return {
    export_version: 1,
    exported_at: exportedAt.toISOString(),
    shop: input.shopName,
    customer: {
      name: input.customer.name,
      phone: input.customer.phone || null,
      language: input.customer.preferredLanguage,
      created_at: localDate(input.customer.createdAt),
    },
    balance: {
      amount_due: Math.max(input.balancePaise, 0) / 100,
      advance: Math.max(-input.balancePaise, 0) / 100,
      amount_due_paise: Math.max(input.balancePaise, 0),
      advance_paise: Math.max(-input.balancePaise, 0),
      currency: 'INR',
      as_of: localDate(exportedAt),
    },
    orders: input.orders.map((order) => ({
      id: orderReferences.get(order.id),
      date: isoDate(order.confirmedAt ?? order.deliveredAt ?? order.createdAt),
      status: order.status,
      text: order.rawInputText,
      total: order.totalPaise / 100,
      total_paise: order.totalPaise,
      delivered_at: isoDate(order.deliveredAt),
      cancelled_at: isoDate(order.cancelledAt),
      items: order.items.map((item) => ({
        name: item.itemName,
        quantity: Number(item.quantity),
        unit: item.unit,
        price: item.unitPricePaise / 100,
        unit_price_paise: item.unitPricePaise,
        line_total: item.lineTotalPaise / 100,
        line_total_paise: item.lineTotalPaise,
      })),
      history: order.revisions.map((revision) => ({
        date: revision.createdAt.toISOString(),
        previous_total_paise: revision.previousTotalPaise,
        new_total_paise: revision.newTotalPaise,
        previous_items: snapshotItems(revision.previousItemsSnapshot),
      })),
    })),
    payments: input.payments.map((payment) => ({
      id: paymentReferences.get(payment.id),
      date: payment.recordedAt.toISOString(),
      amount: payment.amountPaise / 100,
      amount_paise: payment.amountPaise,
      method: payment.method,
      note: payment.note,
      status: payment.isUndone ? 'undone' : 'active',
      undone_at: isoDate(payment.undoneAt),
      related_order: payment.orderId
        ? (orderReferences.get(payment.orderId) ?? null)
        : null,
    })),
    promises: input.promises.map((promise, index) => ({
      id: `promise_${index + 1}`,
      amount: promise.promisedAmountPaise / 100,
      amount_paise: promise.promisedAmountPaise,
      paid_amount_paise: promise.paidAmountPaise,
      promised_date: promise.promisedDate,
      status: promise.status,
      reschedule_count: promise.rescheduleCount,
      created_at: promise.createdAt.toISOString(),
    })),
    ledger_history: input.ledgerEntries.map((entry) => ({
      date: entry.createdAt.toISOString(),
      type: entry.entryType,
      amount_paise: entry.deltaPaise,
      source:
        entry.entryType === 'opening_balance'
          ? 'paper_diary_import'
          : 'shop_ledger',
    })),
    memory_notes: input.memory.notes.map((note) => ({
      text: note.text,
      date: note.date,
      source: note.source,
      corrected: note.corrected,
      history: note.history,
    })),
    memory_events: input.memory.events,
    memory_habits: input.memory.habits,
    memory_intentions: input.memory.intentions,
    memory_status: input.memory.status,
    notes: [
      ...(input.memory.status === 'partial'
        ? ['Recent entries may still be processing and may not appear yet.']
        : []),
      ...(input.memory.status === 'unavailable'
        ? ['Memory notes were unavailable when this export was created.']
        : []),
      ...(input.memory.historyIncomplete
        ? ['Memory correction history could not be retrieved for every note.']
        : []),
      'Internal workflow labels, payment risk levels, and owner-only override notes are not included.',
      ...(input.orders.length === 0 ? ['No orders yet.'] : []),
    ],
  };
}

export function buildCustomerExportPreview(input: {
  customerName: string;
  balancePaise: number;
  orders: CustomerExportInput['orders'];
  payments: CustomerExportInput['payments'];
  promises: CustomerExportInput['promises'];
  memory: CustomerMemoryExport;
}) {
  return {
    customerName: input.customerName,
    balancePaise: input.balancePaise,
    counts: {
      orders: input.orders.length,
      payments: input.payments.length,
      promises: input.promises.length,
      memoryNotes: input.memory.notes.length,
    },
    recentOrders: [...input.orders]
      .sort(
        (a, b) =>
          (b.confirmedAt ?? b.createdAt).getTime() -
          (a.confirmedAt ?? a.createdAt).getTime(),
      )
      .slice(0, 3)
      .map((order) => ({
        date: isoDate(order.confirmedAt ?? order.createdAt) ?? '',
        status: order.status,
        totalPaise: order.totalPaise,
      })),
    recentPayments: [...input.payments]
      .sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime())
      .slice(0, 3)
      .map((payment) => ({
        date: payment.recordedAt.toISOString(),
        amountPaise: payment.amountPaise,
        status: payment.isUndone ? ('undone' as const) : ('active' as const),
      })),
    memoryNotes: input.memory.notes.map(
      ({ memoryId, text, date, source, corrected }) => ({
        memoryId,
        text,
        date,
        source,
        corrected,
      }),
    ),
    memoryStatus: input.memory.status,
    memoryHistoryIncomplete: input.memory.historyIncomplete,
    largeExport:
      input.orders.length +
        input.payments.length +
        input.promises.length +
        input.memory.notes.length >
      LARGE_EXPORT_RECORD_THRESHOLD,
  };
}
