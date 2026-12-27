import { desc, sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// ---------------------------------------------------------------------------
// PostgreSQL Enums
// ---------------------------------------------------------------------------

export const languageCodeEnum = pgEnum('language_code', ['en', 'bn', 'banglish']);

export const orderSourceEnum = pgEnum('order_source', [
  'customer_magic_link',
  'owner_shorthand',
  'owner_manual',
]);

export const orderStatusEnum = pgEnum('order_status', [
  'draft',
  'needs_owner_approval',
  'confirmed',
  'delivered',
  'cancelled',
]);

export const paymentMethodEnum = pgEnum('payment_method', ['cash', 'upi']);

export const promiseStatusEnum = pgEnum('promise_status', [
  'open',
  'kept',
  'partly_kept',
  'broken',
  'rescheduled',
  'pending',
  'fulfilled',
  'cancelled',
]);

export const ledgerEntryTypeEnum = pgEnum('ledger_entry_type', [
  'opening_balance',
  'order_confirmed',
  'order_edit_delta',
  'order_cancelled',
  'payment_received',
  'payment_undone',
]);

export const memorySyncOpEnum = pgEnum('memory_sync_op', ['add', 'correct', 'forget']);

export const memorySyncStatusEnum = pgEnum('memory_sync_status', [
  'pending',
  'synced',
  'failed',
]);

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export const shops = pgTable('shops', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(),
  ownerEmail: varchar('owner_email', { length: 255 }).notNull().unique(),
  ownerPasswordHash: text('owner_password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const ownerSessions = pgTable(
  'owner_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('owner_sessions_shop_id_idx').on(table.shopId)],
);

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    phone: varchar('phone', { length: 20 }).notNull(),
    magicTokenHash: char('magic_token_hash', { length: 64 }).notNull().unique(),
    magicTokenEncrypted: text('magic_token_encrypted').notNull(),
    geniffySpaceId: varchar('geniffy_space_id', { length: 120 }).notNull().unique(),
    openingBalancePaise: integer('opening_balance_paise').notNull().default(0),
    cachedBalancePaise: integer('cached_balance_paise').notNull().default(0),
    creditLimitPaise: integer('credit_limit_paise'),
    preferredLanguage: languageCodeEnum('preferred_language').notNull().default('en'),
    quickNote: text('quick_note'),
    memoryLearningUntil: timestamp('memory_learning_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('customers_shop_id_phone_unique').on(table.shopId, table.phone),
    index('customers_shop_balance_idx').on(table.shopId, desc(table.cachedBalancePaise)),
  ],
);

export const catalogItems = pgTable(
  'catalog_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    canonicalName: varchar('canonical_name', { length: 120 }).notNull(),
    aliases: jsonb('aliases')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    defaultUnit: varchar('default_unit', { length: 20 }).notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('catalog_items_unit_price_paise_positive', sql`${table.unitPricePaise} > 0`),
    index('catalog_items_shop_active_idx').on(table.shopId, table.isActive),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    source: orderSourceEnum('source').notNull(),
    status: orderStatusEnum('status').notNull().default('draft'),
    rawInputText: text('raw_input_text').notNull(),
    draftedFromMemory: boolean('drafted_from_memory').notNull().default(false),
    totalPaise: integer('total_paise').notNull(),
    cancellationReason: text('cancellation_reason'),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).unique(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('orders_total_paise_non_negative', sql`${table.totalPaise} >= 0`),
    check(
      'orders_cancellation_reason_required',
      sql`${table.status} <> 'cancelled' OR (${table.cancellationReason} IS NOT NULL AND length(trim(${table.cancellationReason})) > 0)`,
    ),
    index('orders_shop_status_created_idx').on(table.shopId, table.status, desc(table.createdAt)),
    index('orders_customer_created_idx').on(table.customerId, desc(table.createdAt)),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    catalogItemId: uuid('catalog_item_id').references(() => catalogItems.id, {
      onDelete: 'set null',
    }),
    itemName: varchar('item_name', { length: 140 }).notNull(),
    quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull(),
    unit: varchar('unit', { length: 20 }).notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    lineTotalPaise: integer('line_total_paise').notNull(),
    isUnpriced: boolean('is_unpriced').notNull().default(false),
  },
  (table) => [
    check('order_items_quantity_positive', sql`${table.quantity} > 0`),
    check('order_items_unit_price_non_negative', sql`${table.unitPricePaise} >= 0`),
    check('order_items_line_total_non_negative', sql`${table.lineTotalPaise} >= 0`),
    index('order_items_order_id_idx').on(table.orderId),
  ],
);

export interface OrderItemSnapshot {
  catalogItemId: string | null;
  itemName: string;
  quantity: string;
  unit: string;
  unitPricePaise: number;
  lineTotalPaise: number;
  isUnpriced: boolean;
}

export const orderRevisions = pgTable(
  'order_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    previousTotalPaise: integer('previous_total_paise').notNull(),
    newTotalPaise: integer('new_total_paise').notNull(),
    previousItemsSnapshot: jsonb('previous_items_snapshot')
      .$type<OrderItemSnapshot[]>()
      .notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('order_revisions_order_id_idx').on(table.orderId)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    amountPaise: integer('amount_paise').notNull(),
    method: paymentMethodEnum('method').notNull(),
    note: text('note'),
    isUndone: boolean('is_undone').notNull().default(false),
    undoneReason: text('undone_reason'),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).unique(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('payments_amount_paise_positive', sql`${table.amountPaise} > 0`),
    index('payments_customer_recorded_idx').on(table.customerId, desc(table.recordedAt)),
  ],
);

export const paymentPromises = pgTable(
  'payment_promises',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    promisedAmountPaise: integer('promised_amount_paise').notNull(),
    paidAmountPaise: integer('paid_amount_paise').notNull().default(0),
    promisedDate: date('promised_date', { mode: 'string' }).notNull(),
    status: promiseStatusEnum('status').notNull().default('open'),
    rescheduleCount: integer('reschedule_count').notNull().default(0),
    rescheduledFromId: uuid('rescheduled_from_id'),
    judgedAt: timestamp('judged_at', { withTimezone: true }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('payment_promises_amount_positive', sql`${table.promisedAmountPaise} > 0`),
    index('payment_promises_shop_status_date_idx').on(
      table.shopId,
      table.status,
      table.promisedDate,
    ),
  ],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    entryType: ledgerEntryTypeEnum('entry_type').notNull(),
    referenceId: uuid('reference_id'),
    deltaPaise: integer('delta_paise').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ledger_entries_customer_created_idx').on(table.customerId, desc(table.createdAt)),
  ],
);

export const creditOverrides = pgTable(
  'credit_overrides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, {
      onDelete: 'set null',
    }),
    action: varchar('action', { length: 32 }).notNull(),
    riskLevelAtTime: varchar('risk_level_at_time', { length: 32 }).notNull(),
    note: text('note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('credit_overrides_customer_created_idx').on(
      table.customerId,
      desc(table.createdAt),
    ),
  ],
);

export const memorySyncQueue = pgTable(
  'memory_sync_queue',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    operation: memorySyncOpEnum('operation').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: memorySyncStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    lastRequestId: varchar('last_request_id', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
  },
  (table) => [
    index('memory_sync_queue_shop_status_idx').on(
      table.shopId,
      table.status,
      table.createdAt,
    ),
  ],
);

export const customerExportEvents = pgTable(
  'customer_export_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shopId: uuid('shop_id')
      .notNull()
      .references(() => shops.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    event: varchar('event', { length: 32 }).notNull(),
    format: varchar('format', { length: 8 }).notNull().default('json'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('customer_export_events_customer_event_created_idx').on(
      table.customerId,
      table.event,
      desc(table.createdAt),
    ),
  ],
);

export const apiRateLimitBuckets = pgTable(
  'api_rate_limit_buckets',
  {
    bucketHash: char('bucket_hash', { length: 64 }).primaryKey(),
    windowStartedAt: timestamp('window_started_at', { withTimezone: true }).notNull(),
    hitCount: integer('hit_count').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    check('api_rate_limit_buckets_hit_count_positive', sql`${table.hitCount} > 0`),
    index('api_rate_limit_buckets_expires_at_idx').on(table.expiresAt),
  ],
);
