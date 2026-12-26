/**
 * Configurable thresholds for the deterministic payment-pattern and
 * broken-promise warning engine. Tune these constants in one place.
 */
export const PAYMENT_PATTERN_CONFIG = {
  /** Timezone used for "today" and promise date comparisons. */
  TIMEZONE: 'Asia/Kolkata',

  /** Grace period in days after promised_date before an unpaid promise is broken. */
  PROMISE_GRACE_DAYS: 1,

  /** Rolling window in days for counting broken promises. */
  BROKEN_LOOKBACK_DAYS: 90,

  /** Minimum settled orders or promises required before assigning a risk label. */
  MIN_HISTORY_RECORDS: 3,

  /** Number of reschedules on a promise chain before it counts as one broken promise. */
  RESCHEDULE_BROKEN_THRESHOLD: 2,

  /** Watch-level thresholds (any one triggers Watch). */
  WATCH_BROKEN_PROMISES_90D: 1,
  WATCH_AVG_DAYS_TO_PAY: 14,
  WATCH_OLDEST_UNPAID_DAYS: 30,

  /** High-level thresholds (any one triggers High). */
  HIGH_BROKEN_PROMISES_90D: 2,
  HIGH_OLDEST_UNPAID_DAYS: 45,
} as const;
