import { PAYMENT_PATTERN_CONFIG } from './config';

export type PaymentRiskLevel =
  | 'normal'
  | 'watch'
  | 'high'
  | 'not_enough_history';

export type ComputedPromiseStatus =
  | 'open'
  | 'kept'
  | 'partly_kept'
  | 'broken'
  | 'rescheduled'
  | 'cancelled';

export interface PatternOrderInput {
  id: string;
  status: string;
  totalPaise: number;
  deliveredAt: Date | string | null;
  confirmedAt: Date | string | null;
  createdAt: Date | string;
}

export interface PatternPaymentInput {
  id: string;
  amountPaise: number;
  isUndone: boolean;
  recordedAt: Date | string;
}

export interface PatternPromiseInput {
  id: string;
  promisedAmountPaise: number;
  promisedDate: string; // YYYY-MM-DD
  status: string;
  rescheduleCount?: number;
  createdAt: Date | string;
  note?: string | null;
}

export interface EvaluatePaymentPatternInput {
  customerName: string;
  currentBalancePaise: number;
  creditLimitPaise: number | null;
  orders: ReadonlyArray<PatternOrderInput>;
  payments: ReadonlyArray<PatternPaymentInput>;
  promises: ReadonlyArray<PatternPromiseInput>;
  now?: Date;
}

export interface JudgedPromiseItem {
  id: string;
  promisedAmountPaise: number;
  paidAmountPaise: number;
  remainingPaise: number;
  promisedDate: string;
  formattedDate: string;
  computedStatus: ComputedPromiseStatus;
  storedStatus: string;
  rescheduleCount: number;
  createdAt: string;
  createdWithPastDate: boolean;
  note: string | null;
}

export interface MissedPromiseDetail {
  id: string;
  promisedDate: string;
  formattedDate: string;
  amountPaise: number;
  remainingPaise: number;
}

export interface PaymentPatternResult {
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
  judgedPromises: JudgedPromiseItem[];
  missedPromiseDetails: MissedPromiseDetail[];
}

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function toIstIsoDate(dateInput: Date | string): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PAYMENT_PATTERN_CONFIG.TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatIsoDateShort(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const month = MONTHS_SHORT[monthIdx] ?? parts[1];
  return `${day} ${month}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y = 1970, m = 1, d = 1] = isoDate.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + days);
  return new Date(utc).toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [y1 = 1970, m1 = 1, d1 = 1] = fromIso.split('-').map(Number);
  const [y2 = 1970, m2 = 1, d2 = 1] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

function formatRupeesCompact(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toFixed(0)}`
    : `₹${rupees.toFixed(2)}`;
}

/**
 * Pure deterministic payment-pattern and broken-promise evaluator.
 * All risk rules and thresholds are read from PAYMENT_PATTERN_CONFIG.
 */
export function evaluatePaymentPattern(
  input: EvaluatePaymentPatternInput,
): PaymentPatternResult {
  const now = input.now ?? new Date();
  const todayIst = toIstIsoDate(now);
  const lookbackStartIst = addDaysIso(
    todayIst,
    -PAYMENT_PATTERN_CONFIG.BROKEN_LOOKBACK_DAYS,
  );

  // 1. Valid payments sorted chronologically
  const validPayments = input.payments
    .filter((p) => !p.isUndone && p.amountPaise > 0)
    .map((p) => ({
      ...p,
      dateIst: toIstIsoDate(p.recordedAt),
      recordedMs: new Date(p.recordedAt).getTime(),
    }))
    .sort((a, b) => a.recordedMs - b.recordedMs);

  // 2. Active (confirmed/delivered) orders sorted chronologically
  const activeOrders = input.orders
    .filter((o) => o.status === 'confirmed' || o.status === 'delivered')
    .map((o) => {
      const refDate = o.deliveredAt ?? o.confirmedAt ?? o.createdAt;
      return {
        ...o,
        refDateIst: toIstIsoDate(refDate),
        refMs: new Date(refDate).getTime(),
      };
    })
    .sort((a, b) => a.refMs - b.refMs);

  // FIFO allocation of payments to orders for avgDaysToPay & oldestUnpaidDays
  let paymentIdx = 0;
  let paymentRem = validPayments[0]?.amountPaise ?? 0;
  const settledDays: number[] = [];
  let oldestUnpaidDateIst: string | null = null;
  let settledOrdersCount = 0;

  for (const order of activeOrders) {
    let remainingOrder = order.totalPaise;
    let lastCoveringDateIst = order.refDateIst;

    while (remainingOrder > 0 && paymentIdx < validPayments.length) {
      const pay = validPayments[paymentIdx]!;
      const used = Math.min(remainingOrder, paymentRem);
      remainingOrder -= used;
      paymentRem -= used;
      lastCoveringDateIst = pay.dateIst;

      if (paymentRem === 0) {
        paymentIdx += 1;
        paymentRem = validPayments[paymentIdx]?.amountPaise ?? 0;
      }
    }

    if (remainingOrder === 0) {
      settledOrdersCount += 1;
      const days = Math.max(0, diffDaysIso(order.refDateIst, lastCoveringDateIst));
      settledDays.push(days);
    } else if (oldestUnpaidDateIst === null) {
      oldestUnpaidDateIst = order.refDateIst;
    }
  }

  const avgDaysToPay =
    settledDays.length > 0
      ? Math.round(
          settledDays.reduce((sum, d) => sum + d, 0) / settledDays.length,
        )
      : null;

  // If balance is <= 0 (settled or advance payment), there is no unpaid due.
  const oldestUnpaidDays =
    input.currentBalancePaise > 0 && oldestUnpaidDateIst !== null
      ? Math.max(0, diffDaysIso(oldestUnpaidDateIst, todayIst))
      : 0;

  // 3. Judge promises chronologically using payments made since each promise was created
  const sortedPromises = [...input.promises].sort((a, b) =>
    a.promisedDate.localeCompare(b.promisedDate),
  );

  // Track remaining unallocated payment amounts from each payment for promise matching
  const promisePaymentPool = validPayments.map((p) => ({
    ...p,
    remainingPaise: p.amountPaise,
  }));

  const judgedPromises: JudgedPromiseItem[] = [];
  let brokenPromises90d = 0;
  let keptPromisesCount = 0;
  let partlyKeptPromisesCount = 0;
  let openPromisesCount = 0;
  let rescheduledPromisesCount = 0;
  const missedPromiseDetails: MissedPromiseDetail[] = [];

  for (const promise of sortedPromises) {
    const createdIst = toIstIsoDate(promise.createdAt);
    const createdWithPastDate = createdIst > promise.promisedDate;
    const rescheduleCount = promise.rescheduleCount ?? 0;
    const formattedDate = formatIsoDateShort(promise.promisedDate);
    const createdAtIso =
      typeof promise.createdAt === 'string'
        ? promise.createdAt
        : promise.createdAt.toISOString();

    if (promise.status === 'cancelled') {
      judgedPromises.push({
        id: promise.id,
        promisedAmountPaise: promise.promisedAmountPaise,
        paidAmountPaise: 0,
        remainingPaise: 0,
        promisedDate: promise.promisedDate,
        formattedDate,
        computedStatus: 'cancelled',
        storedStatus: promise.status,
        rescheduleCount,
        createdAt: createdAtIso,
        createdWithPastDate,
        note: promise.note ?? null,
      });
      continue;
    }

    if (promise.status === 'rescheduled') {
      rescheduledPromisesCount += 1;
      const countsAsBroken =
        rescheduleCount >= PAYMENT_PATTERN_CONFIG.RESCHEDULE_BROKEN_THRESHOLD &&
        promise.promisedDate >= lookbackStartIst;
      if (countsAsBroken) {
        brokenPromises90d += 1;
        missedPromiseDetails.push({
          id: promise.id,
          promisedDate: promise.promisedDate,
          formattedDate,
          amountPaise: promise.promisedAmountPaise,
          remainingPaise: promise.promisedAmountPaise,
        });
      }
      judgedPromises.push({
        id: promise.id,
        promisedAmountPaise: promise.promisedAmountPaise,
        paidAmountPaise: 0,
        remainingPaise: promise.promisedAmountPaise,
        promisedDate: promise.promisedDate,
        formattedDate,
        computedStatus: 'rescheduled',
        storedStatus: promise.status,
        rescheduleCount,
        createdAt: createdAtIso,
        createdWithPastDate,
        note: promise.note ?? null,
      });
      continue;
    }

    // Allocate payments recorded on or after the promise's creation date
    let paidToward = 0;
    for (const pay of promisePaymentPool) {
      if (pay.remainingPaise <= 0) continue;
      if (pay.dateIst < createdIst) continue;
      const take = Math.min(
        promise.promisedAmountPaise - paidToward,
        pay.remainingPaise,
      );
      if (take > 0) {
        paidToward += take;
        pay.remainingPaise -= take;
      }
      if (paidToward >= promise.promisedAmountPaise) break;
    }

    const remainingPaise = Math.max(0, promise.promisedAmountPaise - paidToward);
    const graceDeadline = addDaysIso(
      promise.promisedDate,
      PAYMENT_PATTERN_CONFIG.PROMISE_GRACE_DAYS,
    );
    const isPastGrace = todayIst > graceDeadline;

    let computedStatus: ComputedPromiseStatus;
    if (
      promise.status === 'kept' ||
      promise.status === 'fulfilled' ||
      paidToward >= promise.promisedAmountPaise ||
      input.currentBalancePaise <= 0
    ) {
      computedStatus = 'kept';
      keptPromisesCount += 1;
    } else if (createdWithPastDate) {
      // Promise created with a past date: do not count as broken automatically
      computedStatus = paidToward > 0 ? 'partly_kept' : 'open';
      if (computedStatus === 'partly_kept') {
        partlyKeptPromisesCount += 1;
      } else {
        openPromisesCount += 1;
      }
    } else if (isPastGrace) {
      if (paidToward > 0) {
        computedStatus = 'partly_kept';
        partlyKeptPromisesCount += 1;
      } else {
        computedStatus = 'broken';
        if (promise.promisedDate >= lookbackStartIst) {
          brokenPromises90d += 1;
          missedPromiseDetails.push({
            id: promise.id,
            promisedDate: promise.promisedDate,
            formattedDate,
            amountPaise: promise.promisedAmountPaise,
            remainingPaise,
          });
        }
      }
    } else {
      computedStatus = paidToward > 0 ? 'partly_kept' : 'open';
      if (computedStatus === 'partly_kept') {
        partlyKeptPromisesCount += 1;
      } else {
        openPromisesCount += 1;
      }
    }

    judgedPromises.push({
      id: promise.id,
      promisedAmountPaise: promise.promisedAmountPaise,
      paidAmountPaise: paidToward,
      remainingPaise,
      promisedDate: promise.promisedDate,
      formattedDate,
      computedStatus,
      storedStatus: promise.status,
      rescheduleCount,
      createdAt: createdAtIso,
      createdWithPastDate,
      note: promise.note ?? null,
    });
  }

  // 4. Evaluate risk level & factual reasons
  const nonCancelledPromisesCount = judgedPromises.filter(
    (p) => p.computedStatus !== 'cancelled',
  ).length;
  const historyCount = settledOrdersCount + nonCancelledPromisesCount;

  const missedDatesText = missedPromiseDetails
    .map((m) => m.formattedDate)
    .join(', ');

  const highReasons: string[] = [];
  const watchReasons: string[] = [];

  if (brokenPromises90d >= PAYMENT_PATTERN_CONFIG.HIGH_BROKEN_PROMISES_90D) {
    highReasons.push(
      `${brokenPromises90d} missed promises in the last ${PAYMENT_PATTERN_CONFIG.BROKEN_LOOKBACK_DAYS} days (${missedDatesText})`,
    );
  } else if (
    brokenPromises90d >= PAYMENT_PATTERN_CONFIG.WATCH_BROKEN_PROMISES_90D
  ) {
    watchReasons.push(
      `${brokenPromises90d} missed promise in the last ${PAYMENT_PATTERN_CONFIG.BROKEN_LOOKBACK_DAYS} days (${missedDatesText})`,
    );
  }

  if (oldestUnpaidDays > PAYMENT_PATTERN_CONFIG.HIGH_OLDEST_UNPAID_DAYS) {
    highReasons.push(`Oldest unpaid due is ${oldestUnpaidDays} days old`);
  } else if (
    oldestUnpaidDays > PAYMENT_PATTERN_CONFIG.WATCH_OLDEST_UNPAID_DAYS
  ) {
    watchReasons.push(`Oldest unpaid due is ${oldestUnpaidDays} days old`);
  }

  if (
    input.creditLimitPaise !== null &&
    input.creditLimitPaise > 0 &&
    input.currentBalancePaise >= input.creditLimitPaise
  ) {
    highReasons.push(
      `Due ${formatRupeesCompact(input.currentBalancePaise)} is at or above credit limit ${formatRupeesCompact(input.creditLimitPaise)}`,
    );
  }

  if (
    avgDaysToPay !== null &&
    avgDaysToPay > PAYMENT_PATTERN_CONFIG.WATCH_AVG_DAYS_TO_PAY
  ) {
    watchReasons.push(`Average payment time is ${avgDaysToPay} days`);
  }

  let level: PaymentRiskLevel;
  let reasons: string[];
  let showLabel = true;

  if (historyCount < PAYMENT_PATTERN_CONFIG.MIN_HISTORY_RECORDS) {
    level = 'not_enough_history';
    showLabel = false;
    reasons = [...highReasons, ...watchReasons];
  } else if (highReasons.length > 0) {
    level = 'high';
    reasons = [...highReasons, ...watchReasons];
  } else if (watchReasons.length > 0) {
    level = 'watch';
    reasons = watchReasons;
  } else {
    level = 'normal';
    reasons = [];
  }

  const warningSummary =
    level === 'high' || level === 'watch'
      ? `${input.customerName} owes ${formatRupeesCompact(input.currentBalancePaise)}. ${reasons[0]}.`
      : null;

  const reminderTone: 'friendly' | 'firm' =
    level === 'high' || level === 'watch' || brokenPromises90d > 0
      ? 'firm'
      : 'friendly';

  return {
    level,
    showLabel,
    reasons,
    warningSummary,
    reminderTone,
    stats: {
      currentBalancePaise: input.currentBalancePaise,
      creditLimitPaise: input.creditLimitPaise,
      brokenPromises90d,
      keptPromisesCount,
      partlyKeptPromisesCount,
      openPromisesCount,
      rescheduledPromisesCount,
      avgDaysToPay,
      oldestUnpaidDays,
      historyCount,
    },
    judgedPromises,
    missedPromiseDetails,
  };
}
