import { z } from 'zod';

// ---------------------------------------------------------------------------
// Shared Domain Enums & Literals
// ---------------------------------------------------------------------------

export const languageCodeSchema = z.enum(['en', 'bn', 'banglish']);
export type LanguageCode = z.infer<typeof languageCodeSchema>;

export const orderSourceSchema = z.enum([
  'customer_magic_link',
  'owner_shorthand',
  'owner_manual',
]);
export type OrderSource = z.infer<typeof orderSourceSchema>;

export const orderStatusSchema = z.enum([
  'draft',
  'needs_owner_approval',
  'confirmed',
  'delivered',
  'cancelled',
]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const paymentMethodSchema = z.enum(['cash', 'upi']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const promiseStatusSchema = z.enum([
  'open',
  'kept',
  'partly_kept',
  'broken',
  'rescheduled',
  'pending',
  'fulfilled',
  'cancelled',
]);
export type PromiseStatus = z.infer<typeof promiseStatusSchema>;

export const paymentRiskLevelSchema = z.enum([
  'normal',
  'watch',
  'high',
  'not_enough_history',
]);
export type PaymentRiskLevel = z.infer<typeof paymentRiskLevelSchema>;

export const ledgerEntryTypeSchema = z.enum([
  'opening_balance',
  'order_confirmed',
  'order_edit_delta',
  'order_cancelled',
  'payment_received',
  'payment_undone',
]);
export type LedgerEntryType = z.infer<typeof ledgerEntryTypeSchema>;

export const memorySyncOpSchema = z.enum(['add', 'correct', 'forget']);
export type MemorySyncOp = z.infer<typeof memorySyncOpSchema>;

export const memorySyncStatusSchema = z.enum(['pending', 'synced', 'failed']);
export type MemorySyncStatus = z.infer<typeof memorySyncStatusSchema>;

export const draftWarningCodeSchema = z.enum([
  'NO_HISTORY_FIRST_TIME',
  'AMBIGUOUS_REFERENCE',
  'UNRECOGNIZED_ITEM',
  'UNIT_MISMATCH',
  'MEMORY_OFFLINE',
  'UNAVAILABLE_CANDIDATE_ITEMS',
]);
export type DraftWarningCode = z.infer<typeof draftWarningCodeSchema>;

export const clarificationAmbiguityTypeSchema = z.enum([
  'past_order',
  'time_window',
  'item_variant',
]);
export type ClarificationAmbiguityType = z.infer<
  typeof clarificationAmbiguityTypeSchema
>;

// ---------------------------------------------------------------------------
// Error & Health Envelopes
// ---------------------------------------------------------------------------

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'UNPRICED_ITEMS'
  | 'ZERO_DUE_BLOCKED'
  | 'RATE_LIMITED'
  | 'MEMORY_OFFLINE'
  | 'LLM_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    requestId: string;
    details?: Record<string, string[]>;
  };
}

export interface HealthResponse {
  ok: boolean;
  testDataOnly: true;
  database: 'ok' | 'error';
  memoryLayer: 'online' | 'offline';
  pendingMemorySyncCount: number;
  requestId: string;
}

// ---------------------------------------------------------------------------
// A. Owner Auth Contracts
// ---------------------------------------------------------------------------

export const ownerLoginRequestSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});
export type OwnerLoginRequest = z.infer<typeof ownerLoginRequestSchema>;

export const ownerRegisterRequestSchema = z
  .object({
    shopName: z
      .string()
      .trim()
      .min(2, 'Shop name must be at least 2 characters.')
      .max(120, 'Shop name must be 120 characters or fewer.'),
    email: z.string().trim().email('Please enter a valid email address.'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be 128 characters or fewer.'),
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });
export type OwnerRegisterRequest = z.infer<typeof ownerRegisterRequestSchema>;

export interface OwnerSessionResponse {
  ok: true;
  authenticated: boolean;
  shop: {
    id: string;
    name: string;
    ownerEmail: string;
  } | null;
  requestId: string;
}

// ---------------------------------------------------------------------------
// B. Customer Onboarding, Ledger & Catalog Contracts
// ---------------------------------------------------------------------------

export const createCustomerRequestSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required.').max(120),
  phone: z
    .string()
    .trim()
    .min(6, 'Please enter a valid phone number.')
    .max(20),
  openingBalancePaise: z.number().int().default(0),
  quickNote: z.string().trim().max(1000).optional(),
  preferredLanguage: languageCodeSchema.default('en'),
});
export type CreateCustomerRequest = z.infer<typeof createCustomerRequestSchema>;

export interface CustomerSummaryDto {
  id: string;
  name: string;
  phone: string;
  openingBalancePaise: number;
  balancePaise: number;
  creditLimitPaise: number | null;
  preferredLanguage: LanguageCode;
  quickNote: string | null;
  memoryLearningUntil: string | null;
  pendingDeliveriesCount: number;
  nextPromiseDate: string | null;
  magicLinkUrl: string;
  createdAt: string;
}

export interface OrderItemDto {
  id: string;
  catalogItemId: string | null;
  itemName: string;
  quantity: number;
  unit: string;
  unitPricePaise: number;
  lineTotalPaise: number;
  isUnpriced: boolean;
  ambiguityNote?: string;
}

export interface OrderDto {
  id: string;
  source: OrderSource;
  status: OrderStatus;
  rawInputText: string;
  draftedFromMemory: boolean;
  draftSourceNote: string | null;
  totalPaise: number;
  cancellationReason: string | null;
  confirmedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  items: OrderItemDto[];
}

export interface PaymentDto {
  id: string;
  orderId: string | null;
  amountPaise: number;
  method: PaymentMethod;
  note: string | null;
  isUndone: boolean;
  undoneReason: string | null;
  undoneAt: string | null;
  recordedAt: string;
}

export interface PaymentPromiseDto {
  id: string;
  promisedAmountPaise: number;
  paidAmountPaise?: number;
  promisedDate: string;
  status: PromiseStatus;
  rescheduleCount?: number;
  note: string | null;
  createdAt: string;
}

export interface JudgedPromiseDto {
  id: string;
  promisedAmountPaise: number;
  paidAmountPaise: number;
  remainingPaise: number;
  promisedDate: string;
  formattedDate: string;
  computedStatus: 'open' | 'kept' | 'partly_kept' | 'broken' | 'rescheduled' | 'cancelled';
  storedStatus: string;
  rescheduleCount: number;
  createdAt: string;
  createdWithPastDate: boolean;
  note: string | null;
}

export interface MissedPromiseDetailDto {
  id: string;
  promisedDate: string;
  formattedDate: string;
  amountPaise: number;
  remainingPaise: number;
}

export interface PaymentPatternDto {
  level: PaymentRiskLevel;
  showLabel: boolean;
  reasons: string[];
  warningSummary: string | null;
  reminderTone: 'friendly' | 'firm';
  stats: {
    currentBalancePaise: number;
    creditLimitPaise: number | null;
    brokenPromises90d: number;
    keptPromisesCount: number;
    partlyKeptPromisesCount: number;
    openPromisesCount: number;
    rescheduledPromisesCount: number;
    avgDaysToPay: number | null;
    oldestUnpaidDays: number;
    historyCount: number;
  };
  judgedPromises: JudgedPromiseDto[];
  missedPromiseDetails: MissedPromiseDetailDto[];
}

export interface CreditOverrideDto {
  id: string;
  orderId: string | null;
  action: string;
  riskLevelAtTime: string;
  note: string;
  createdAt: string;
}

export interface LedgerEntryDto {
  id: string;
  entryType: LedgerEntryType;
  referenceId: string | null;
  deltaPaise: number;
  note: string | null;
  createdAt: string;
}

export interface CustomerDetailResponse {
  ok: true;
  customer: CustomerSummaryDto;
  orders: OrderDto[];
  payments: PaymentDto[];
  promises: PaymentPromiseDto[];
  ledger: LedgerEntryDto[];
  paymentPattern: PaymentPatternDto;
  overrides: CreditOverrideDto[];
  memoryLearningUntil: string | null;
  requestId: string;
}

export const catalogItemCreateSchema = z.object({
  canonicalName: z.string().trim().min(1, 'Item name is required.').max(120),
  aliases: z.array(z.string().trim().min(1).max(80)).default([]),
  defaultUnit: z.string().trim().min(1, 'Unit is required.').max(20),
  unitPricePaise: z.number().int().positive('Unit price must be greater than zero.'),
});
export type CatalogItemCreateRequest = z.infer<typeof catalogItemCreateSchema>;

export const catalogItemUpdateSchema = z
  .object({
    canonicalName: z.string().trim().min(1).max(120).optional(),
    aliases: z.array(z.string().trim().min(1).max(80)).optional(),
    defaultUnit: z.string().trim().min(1).max(20).optional(),
    unitPricePaise: z.number().int().positive('Unit price must be greater than zero.').optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (obj) => Object.values(obj).some((v) => v !== undefined),
    'At least one field must be provided to update.',
  );
export type CatalogItemUpdateRequest = z.infer<typeof catalogItemUpdateSchema>;

export interface CatalogItemDto {
  id: string;
  canonicalName: string;
  aliases: string[];
  defaultUnit: string;
  unitPricePaise: number;
  isActive: boolean;
}

export const reminderRequestSchema = z.object({
  language: languageCodeSchema.optional(),
});
export type ReminderRequest = z.infer<typeof reminderRequestSchema>;

export interface ReminderResponse {
  ok: true;
  reminderText: string;
  amountPaise: number;
  language: LanguageCode;
  requestId: string;
}

// ---------------------------------------------------------------------------
// C. Today Dashboard Contracts
// ---------------------------------------------------------------------------

export interface TodayDeliveryDto {
  orderId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  totalPaise: number;
  confirmedAt: string;
  items: OrderItemDto[];
}

export interface TodayCollectionDto {
  customerId: string;
  customerName: string;
  customerPhone: string;
  latestOrder: {
    totalPaise: number;
    status: 'confirmed' | 'delivered' | 'needs_owner_approval';
    items: OrderItemDto[];
  } | null;
  balancePaise: number;
  preferredLanguage: LanguageCode;
  promiseId: string | null;
  promisedAmountPaise: number | null;
  promisedDate: string | null;
  riskLevel: PaymentRiskLevel;
  showRiskLabel: boolean;
  riskReasons: string[];
}

export interface TodayPendingApprovalDto {
  orderId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  balancePaise: number;
  totalPaise: number;
  preferredLanguage: LanguageCode;
  createdAt: string;
  items: OrderItemDto[];
  paymentPattern: PaymentPatternDto;
}

export interface TodayDashboardResponse {
  ok: true;
  deliveries: TodayDeliveryDto[];
  pendingApprovals: TodayPendingApprovalDto[];
  collections: {
    overduePromises: TodayCollectionDto[];
    dueTodayPromises: TodayCollectionDto[];
    otherDues: TodayCollectionDto[];
  };
  memoryBanner: {
    memoryOnline: boolean;
    pendingSyncCount: number;
  };
  requestId: string;
}

// ---------------------------------------------------------------------------
// D. Hybrid Order Drafting & Confirmation Contracts
// ---------------------------------------------------------------------------

export const orderItemMutationSchema = z.object({
  catalogItemId: z.string().uuid().nullable().optional(),
  itemName: z.string().trim().min(1, 'Item name is required.').max(140),
  quantity: z.number().positive('Quantity must be greater than zero.'),
  unit: z.string().trim().min(1, 'Unit is required.').max(20),
  unitPricePaise: z.number().int().nonnegative().optional(),
});
export type OrderItemMutationInput = z.infer<typeof orderItemMutationSchema>;

export const draftOrderRequestSchema = z
  .object({
    customerId: z.string().uuid().optional(),
    rawInputText: z.string().trim().max(2000).optional(),
    source: orderSourceSchema,
    manualItems: z.array(orderItemMutationSchema).min(1).optional(),
  })
  .refine(
    (val) =>
      (val.manualItems && val.manualItems.length > 0) ||
      Boolean(val.rawInputText && val.rawInputText.trim().length > 0),
    {
      message: 'Please type what is needed or pick items from the price list.',
      path: ['rawInputText'],
    },
  );
export type DraftOrderRequest = z.infer<typeof draftOrderRequestSchema>;

export interface DraftWarningDto {
  code: DraftWarningCode;
  message: string;
  itemName?: string;
}

export interface ClarificationOptionDto {
  optionId: string;
  kind: 'order' | 'catalog_item';
  orderId: string | null;
  catalogItemId: string | null;
  title: string;
  dateLabel: string;
  keyItemsSummary: string;
  totalPaise: number;
  patternKey: string;
  hasUnavailableItems: boolean;
}

export interface PendingClarificationDto {
  clarificationId: string;
  ambiguityType: ClarificationAmbiguityType;
  questionText: string;
  detectedLanguage: LanguageCode;
  rawInputText: string;
  attemptCount: number;
  options: ClarificationOptionDto[];
  expiresAt: string;
}

export interface DraftOrderResponse {
  ok: true;
  status: 'draft' | 'clarification_required';
  clarification?: PendingClarificationDto;
  draftOrderId: string;
  draftedFromMemory: boolean;
  memoryOfflineFallback: boolean;
  usedOrderHistoryFallback?: boolean;
  detectedLanguage: LanguageCode;
  items: OrderItemDto[];
  warnings: DraftWarningDto[];
  orderTotalPaise: number;
  currentBalancePaise: number;
  projectedBalancePaise: number;
  canConfirm: boolean;
  ownerCreditWarning?: PaymentPatternDto | null;
  draftSourceNote?: string | null;
  clarificationId?: string | null;
  canChangeClarificationChoice?: boolean;
  requestId: string;
}

export const resolveClarificationRequestSchema = z
  .object({
    customerId: z.string().uuid('Invalid customer ID.').optional(),
    clarificationId: z.string().uuid('Invalid clarification ID.'),
    selectedOptionId: z.string().trim().min(1).max(128).optional(),
    freeTextAnswer: z.string().trim().min(1).max(500).optional(),
    dismiss: z.boolean().optional(),
    reopen: z.boolean().optional(),
  })
  .refine(
    (val) =>
      Boolean(val.selectedOptionId) ||
      Boolean(val.freeTextAnswer) ||
      val.dismiss === true ||
      val.reopen === true,
    {
      message: 'Please choose an option or enter a reply.',
    },
  );
export type ResolveClarificationRequest = z.infer<
  typeof resolveClarificationRequestSchema
>;

export const confirmOrderRequestSchema = z.object({
  items: z.array(orderItemMutationSchema).min(1).optional(),
  overrideNote: z.string().trim().max(500).optional(),
});
export type ConfirmOrderRequest = z.infer<typeof confirmOrderRequestSchema>;

export interface ConfirmOrderResponse {
  ok: true;
  orderId: string;
  status: 'confirmed' | 'needs_owner_approval';
  customerMessage?: string;
  totalPaise: number;
  newBalancePaise: number;
  memorySyncStatus: MemorySyncStatus;
  memoryLearningUntil: string | null;
  requestId: string;
}

// ---------------------------------------------------------------------------
// E. Order Lifecycle, Payments & Promises Contracts
// ---------------------------------------------------------------------------

export const editOrderRequestSchema = z.object({
  reason: z.string().trim().min(1, 'Please provide a reason for editing.').max(500),
  items: z.array(orderItemMutationSchema).min(1, 'Order must have at least one item.'),
});
export type EditOrderRequest = z.infer<typeof editOrderRequestSchema>;

export const cancelOrderRequestSchema = z.object({
  reason: z.string().trim().min(1, 'Please provide a cancellation reason.').max(500),
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Cancellation must be explicitly confirmed.' }),
  }),
});
export type CancelOrderRequest = z.infer<typeof cancelOrderRequestSchema>;

export const recordPaymentRequestSchema = z.object({
  amountPaise: z
    .number()
    .int('Payment amount must be whole paise.')
    .positive('Payment amount must be greater than zero.'),
  method: paymentMethodSchema,
  orderId: z.string().uuid().optional(),
  note: z.string().trim().max(500).optional(),
});
export type RecordPaymentRequest = z.infer<typeof recordPaymentRequestSchema>;

export const undoPaymentRequestSchema = z.object({
  reason: z.string().trim().min(1, 'Please provide a reason to undo this payment.').max(500),
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Undo payment must be explicitly confirmed.' }),
  }),
});
export type UndoPaymentRequest = z.infer<typeof undoPaymentRequestSchema>;

export const createPromiseRequestSchema = z.object({
  promisedAmountPaise: z
    .number()
    .int()
    .positive('Promised amount must be greater than zero.'),
  promisedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Promised date must be YYYY-MM-DD.'),
  note: z.string().trim().max(500).optional(),
});
export type CreatePromiseRequest = z.infer<typeof createPromiseRequestSchema>;

export const reschedulePromiseRequestSchema = z.object({
  newPromisedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'New promised date must be YYYY-MM-DD.'),
  note: z.string().trim().max(500).optional(),
});
export type ReschedulePromiseRequest = z.infer<
  typeof reschedulePromiseRequestSchema
>;

export const creditOverrideRequestSchema = z.object({
  note: z
    .string()
    .trim()
    .min(1, 'Please add a short note for this override.')
    .max(500),
  orderId: z.string().uuid().optional(),
});
export type CreditOverrideRequest = z.infer<typeof creditOverrideRequestSchema>;

export const updateCreditLimitRequestSchema = z.object({
  creditLimitPaise: z
    .number()
    .int()
    .positive('Credit limit must be greater than zero.')
    .nullable(),
});
export type UpdateCreditLimitRequest = z.infer<
  typeof updateCreditLimitRequestSchema
>;

// ---------------------------------------------------------------------------
// F. Customer Magic Link & Memory Inspector Contracts
// ---------------------------------------------------------------------------

export interface CustomerMagicProfileResponse {
  ok: true;
  shopName: string;
  customerName: string;
  balancePaise: number;
  preferredLanguage: LanguageCode;
  memoryLearningUntil: string | null;
  memoryOnline: boolean;
  recentOrders: OrderDto[];
  recentPayments: PaymentDto[];
  requestId: string;
}

export type CustomerExportMemoryStatus =
  | 'complete'
  | 'partial'
  | 'unavailable';

export interface CustomerExportMemoryNoteDto {
  memoryId: number;
  text: string;
  date: string | null;
  source: string;
  corrected: boolean | null;
}

export interface CustomerExportPreviewResponse {
  ok: true;
  customerName: string;
  balancePaise: number;
  counts: {
    orders: number;
    payments: number;
    promises: number;
    memoryNotes: number;
  };
  recentOrders: Array<{
    date: string;
    status: string;
    totalPaise: number;
  }>;
  recentPayments: Array<{
    date: string;
    amountPaise: number;
    status: 'active' | 'undone';
  }>;
  memoryNotes: CustomerExportMemoryNoteDto[];
  memoryStatus: CustomerExportMemoryStatus;
  memoryLearningInProgress: boolean;
  memoryHistoryIncomplete: boolean;
  largeExport: boolean;
  requestId: string;
}

export const customerExportRequestSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit confirmation code.'),
});
export type CustomerExportRequest = z.infer<
  typeof customerExportRequestSchema
>;

export const customerMemoryCorrectionRequestSchema = z.object({
  memoryId: z.number().int().positive(),
  correctionText: z
    .string()
    .trim()
    .min(1, 'Correction text cannot be empty.')
    .max(1000),
});
export type CustomerMemoryCorrectionRequest = z.infer<
  typeof customerMemoryCorrectionRequestSchema
>;

export const deleteCustomerRequestSchema = z.object({
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Customer deletion must be explicitly confirmed.' }),
  }),
  customerName: z.string().trim().min(1).max(120),
});
export type DeleteCustomerRequest = z.infer<
  typeof deleteCustomerRequestSchema
>;

export const forgetConfirmSchema = z.object({
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Forget action must be explicitly confirmed.' }),
  }),
});
export type ForgetConfirmRequest = z.infer<typeof forgetConfirmSchema>;

export const correctMemoryRequestSchema = z.object({
  correctionText: z
    .string()
    .trim()
    .min(1, 'Correction text cannot be empty.')
    .max(1000),
});
export type CorrectMemoryRequest = z.infer<typeof correctMemoryRequestSchema>;

export interface CustomerMemoryEntryDto {
  customerId: string;
  customerName: string;
  geniffySpaceId: string;
  contextSummary: string;
  sources: string[];
  learningInProgress: boolean;
  memoryLearningUntil: string | null;
}

export interface MemoryInspectorResponse {
  ok: true;
  memoryOnline: boolean;
  pendingSyncCount: number;
  entries: CustomerMemoryEntryDto[];
  requestId: string;
}

export interface RetrySyncResponse {
  ok: true;
  syncedCount: number;
  remainingCount: number;
  requestId: string;
}

// ---------------------------------------------------------------------------
// G. Physical Diary / Khata OCR Import Contracts
// ---------------------------------------------------------------------------

export const ocrEntryKindSchema = z.enum([
  'opening_balance',
  'credit_order',
  'payment',
  'note_only',
]);
export type OcrEntryKind = z.infer<typeof ocrEntryKindSchema>;

export const ocrConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type OcrConfidence = z.infer<typeof ocrConfidenceSchema>;

export const ocrCatalogVerificationSchema = z.enum([
  'verified_exact',
  'auto_priced',
  'price_mismatch',
  'unrecognized_items',
  'not_applicable',
]);
export type OcrCatalogVerification = z.infer<
  typeof ocrCatalogVerificationSchema
>;

export const ocrResolvedItemSchema = z.object({
  catalogItemId: z.string().uuid().nullable(),
  itemName: z.string().trim().min(1).max(120),
  quantity: z.number().positive(),
  unit: z.string().trim().min(1).max(20),
  unitPricePaise: z.number().int().min(0),
  lineTotalPaise: z.number().int().min(0),
  matchedCatalog: z.boolean(),
  mismatchReason: z.string().trim().max(240).nullable().optional(),
});
export type OcrResolvedItemDto = z.infer<typeof ocrResolvedItemSchema>;

export const ocrImageInputSchema = z.object({
  mimeType: z.enum([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
  ]),
  base64Data: z
    .string()
    .trim()
    .min(16, 'Image payload cannot be empty.')
    .max(8_000_000, 'Uploaded image is too large (max ~5.5 MB).'),
  fileName: z.string().trim().max(180).optional(),
});
export type OcrImageInput = z.infer<typeof ocrImageInputSchema>;

export const ocrExtractRequestSchema = z.object({
  images: z
    .array(ocrImageInputSchema)
    .min(1, 'Please upload at least one khata photo.')
    .max(5, 'Upload up to 5 photos per scan.'),
  hint: z.string().trim().max(300).optional(),
});
export type OcrExtractRequest = z.infer<typeof ocrExtractRequestSchema>;

export interface OcrMatchedCustomerDto {
  id: string;
  name: string;
  phone: string;
  currentBalancePaise: number;
  preferredLanguage: LanguageCode;
  matchType: 'phone' | 'name' | 'fuzzy_name';
}

export interface OcrExtractedCustomerDto {
  tempId: string;
  name: string;
  phone: string | null;
  preferredLanguage: LanguageCode;
  entryKind: OcrEntryKind;
  amountPaise: number;
  catalogTotalPaise: number;
  catalogVerification: OcrCatalogVerification;
  catalogVerificationNote: string | null;
  isAdvance: boolean;
  isDelivered: boolean;
  promisedDate: string | null;
  promisedAmountPaise: number | null;
  itemsSummary: string | null;
  resolvedItems: OcrResolvedItemDto[];
  notes: string | null;
  rawExcerpt: string;
  confidence: OcrConfidence;
  needsReview: boolean;
  autoApprovable: boolean;
  reviewReason: string | null;
  matchedCustomer: OcrMatchedCustomerDto | null;
}

export interface OcrExtractResponse {
  ok: true;
  pageSummary: string;
  entries: OcrExtractedCustomerDto[];
  autoApprovableCount: number;
  existingCustomers: Array<{
    id: string;
    name: string;
    phone: string;
    balancePaise: number;
    preferredLanguage: LanguageCode;
  }>;
  requestId: string;
}

export const ocrCommitEntrySchema = z
  .object({
    tempId: z.string().trim().min(1).max(80),
    mode: z.enum(['create', 'update_existing', 'skip']),
    existingCustomerId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1, 'Customer name is required.').max(120),
    phone: z.string().trim().max(20).nullable().optional(),
    preferredLanguage: languageCodeSchema.default('en'),
    entryKind: ocrEntryKindSchema,
    amountPaise: z.number().int().min(0).default(0),
    isAdvance: z.boolean().default(false),
    isDelivered: z.boolean().default(false),
    paymentMethod: paymentMethodSchema.default('cash'),
    promisedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Promise date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
    promisedAmountPaise: z.number().int().min(0).nullable().optional(),
    resolvedItems: z.array(ocrResolvedItemSchema).optional(),
    itemsSummary: z.string().trim().max(500).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    rawExcerpt: z.string().trim().max(1000).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === 'skip') {
      return;
    }
    if (val.mode === 'create') {
      const cleanPhone = (val.phone ?? '').trim();
      if (cleanPhone.length < 6) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['phone'],
          message: 'Phone number (min 6 chars) is required to create a new customer.',
        });
      }
    }
    if (val.mode === 'update_existing' && !val.existingCustomerId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['existingCustomerId'],
        message: 'Select an existing customer to update.',
      });
    }
    if (
      (val.entryKind === 'credit_order' || val.entryKind === 'payment') &&
      val.amountPaise <= 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amountPaise'],
        message: 'Amount must be greater than zero for an order or payment.',
      });
    }
  });
export type OcrCommitEntry = z.infer<typeof ocrCommitEntrySchema>;

export const ocrCommitRequestSchema = z.object({
  entries: z
    .array(ocrCommitEntrySchema)
    .min(1, 'At least one entry is required.'),
});
export type OcrCommitRequest = z.infer<typeof ocrCommitRequestSchema>;

export interface OcrCommitResultItemDto {
  tempId: string;
  action: 'created' | 'updated' | 'skipped';
  customerId: string | null;
  customerName: string;
  newBalancePaise: number | null;
  magicLinkUrl: string | null;
  promiseCreated: boolean;
  catalogItemCount: number;
  memorySyncStatus: MemorySyncStatus | null;
}

export interface OcrCommitResponse {
  ok: true;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  promisesCreatedCount: number;
  results: OcrCommitResultItemDto[];
  requestId: string;
}
