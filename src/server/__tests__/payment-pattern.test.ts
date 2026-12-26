import { describe, expect, it } from 'vitest';
import {
  evaluatePaymentPattern,
  toIstIsoDate,
  type PatternOrderInput,
  type PatternPaymentInput,
  type PatternPromiseInput,
} from '../payment-pattern/engine';

const NOW = new Date('2026-12-22T10:00:00+05:30');

function makeOrder(
  id: string,
  totalPaise: number,
  dateIso: string,
  status = 'delivered',
): PatternOrderInput {
  return {
    id,
    status,
    totalPaise,
    deliveredAt: `${dateIso}T10:00:00+05:30`,
    confirmedAt: `${dateIso}T09:00:00+05:30`,
    createdAt: `${dateIso}T09:00:00+05:30`,
  };
}

function makePayment(
  id: string,
  amountPaise: number,
  dateIso: string,
  isUndone = false,
): PatternPaymentInput {
  return {
    id,
    amountPaise,
    isUndone,
    recordedAt: `${dateIso}T11:00:00+05:30`,
  };
}

function makePromise(
  id: string,
  promisedAmountPaise: number,
  promisedDate: string,
  createdDate: string,
  status = 'open',
  rescheduleCount = 0,
): PatternPromiseInput {
  return {
    id,
    promisedAmountPaise,
    promisedDate,
    status,
    rescheduleCount,
    createdAt: `${createdDate}T10:00:00+05:30`,
  };
}

describe('evaluatePaymentPattern', () => {
  it('returns not_enough_history with showLabel=false when history < 3', () => {
    const result = evaluatePaymentPattern({
      customerName: 'New Customer',
      currentBalancePaise: 20000,
      creditLimitPaise: null,
      orders: [makeOrder('o1', 20000, '2026-12-20')],
      payments: [],
      promises: [],
      now: NOW,
    });

    expect(result.level).toBe('not_enough_history');
    expect(result.showLabel).toBe(false);
    expect(result.warningSummary).toBeNull();
  });

  it('returns normal when 3+ settled orders are paid promptly and no promises broken', () => {
    const result = evaluatePaymentPattern({
      customerName: 'Sita',
      currentBalancePaise: 0,
      creditLimitPaise: 200000,
      orders: [
        makeOrder('o1', 30000, '2026-11-01'),
        makeOrder('o2', 40000, '2026-11-15'),
        makeOrder('o3', 50000, '2026-12-01'),
      ],
      payments: [
        makePayment('p1', 30000, '2026-11-05'),
        makePayment('p2', 40000, '2026-11-20'),
        makePayment('p3', 50000, '2026-12-05'),
      ],
      promises: [],
      now: NOW,
    });

    expect(result.level).toBe('normal');
    expect(result.showLabel).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.stats.avgDaysToPay).toBe(4);
    expect(result.reminderTone).toBe('friendly');
  });

  it('respects 1-day grace period before marking a promise broken', () => {
    // Promised for 2026-12-21, NOW is 2026-12-22 (within 1-day grace)
    const withinGrace = evaluatePaymentPattern({
      customerName: 'Ramesh',
      currentBalancePaise: 50000,
      creditLimitPaise: null,
      orders: [
        makeOrder('o1', 20000, '2026-11-01'),
        makeOrder('o2', 20000, '2026-11-10'),
        makeOrder('o3', 50000, '2026-12-10'),
      ],
      payments: [
        makePayment('p1', 20000, '2026-11-02'),
        makePayment('p2', 20000, '2026-11-12'),
      ],
      promises: [makePromise('pr1', 50000, '2026-12-21', '2026-12-15')],
      now: NOW,
    });

    expect(withinGrace.judgedPromises[0]?.computedStatus).toBe('open');
    expect(withinGrace.level).toBe('normal');

    // Promised for 2026-12-20, NOW is 2026-12-22 (past 1-day grace -> broken -> watch)
    const pastGrace = evaluatePaymentPattern({
      customerName: 'Ramesh',
      currentBalancePaise: 50000,
      creditLimitPaise: null,
      orders: [
        makeOrder('o1', 20000, '2026-11-01'),
        makeOrder('o2', 20000, '2026-11-10'),
        makeOrder('o3', 50000, '2026-12-10'),
      ],
      payments: [
        makePayment('p1', 20000, '2026-11-02'),
        makePayment('p2', 20000, '2026-11-12'),
      ],
      promises: [makePromise('pr1', 50000, '2026-12-20', '2026-12-15')],
      now: NOW,
    });

    expect(pastGrace.judgedPromises[0]?.computedStatus).toBe('broken');
    expect(pastGrace.level).toBe('watch');
    expect(pastGrace.reasons[0]).toContain('1 missed promise in the last 90 days (20 Dec)');
  });

  it('flags High for 2+ broken promises in 90 days and drops to Watch after partial payment covers one', () => {
    const baseInput = {
      customerName: 'Anil',
      creditLimitPaise: null,
      orders: [
        makeOrder('o1', 30000, '2026-11-01'),
        makeOrder('o2', 30000, '2026-12-01'),
        makeOrder('o3', 50000, '2026-12-10'),
      ],
      promises: [
        makePromise('pr1', 30000, '2026-12-12', '2026-12-05'),
        makePromise('pr2', 50000, '2026-12-19', '2026-12-13'),
      ],
      now: NOW,
    };

    const beforePay = evaluatePaymentPattern({
      ...baseInput,
      currentBalancePaise: 80000,
      payments: [makePayment('p1', 30000, '2026-11-03')],
    });

    expect(beforePay.level).toBe('high');
    expect(beforePay.stats.brokenPromises90d).toBe(2);
    expect(beforePay.warningSummary).toBe(
      'Anil owes ₹800. 2 missed promises in the last 90 days (12 Dec, 19 Dec).',
    );
    expect(beforePay.reminderTone).toBe('firm');

    // Anil pays ₹300 on Dec 22 -> first ₹300 promise is now kept, 1 broken remains -> Watch
    const afterPay = evaluatePaymentPattern({
      ...baseInput,
      currentBalancePaise: 50000,
      payments: [
        makePayment('p1', 30000, '2026-11-03'),
        makePayment('p2', 30000, '2026-12-22'),
      ],
    });

    expect(afterPay.level).toBe('watch');
    expect(afterPay.stats.brokenPromises90d).toBe(1);
    expect(afterPay.judgedPromises[0]?.computedStatus).toBe('kept');
    expect(afterPay.judgedPromises[1]?.computedStatus).toBe('broken');
  });

  it('triggers Watch for avgDaysToPay > 14 and High for oldestUnpaidDays > 45 or creditLimit reached', () => {
    const slowPayer = evaluatePaymentPattern({
      customerName: 'Slow',
      currentBalancePaise: 0,
      creditLimitPaise: null,
      orders: [
        makeOrder('o1', 10000, '2026-10-01'),
        makeOrder('o2', 10000, '2026-10-10'),
        makeOrder('o3', 10000, '2026-11-01'),
      ],
      payments: [
        makePayment('p1', 10000, '2026-10-21'), // 20d
        makePayment('p2', 10000, '2026-10-30'), // 20d
        makePayment('p3', 10000, '2026-11-21'), // 20d
      ],
      promises: [],
      now: NOW,
    });
    expect(slowPayer.level).toBe('watch');
    expect(slowPayer.reasons[0]).toContain('Average payment time is 20 days');

    const overLimit = evaluatePaymentPattern({
      customerName: 'Limit',
      currentBalancePaise: 100000,
      creditLimitPaise: 100000,
      orders: [
        makeOrder('o0', 10000, '2026-10-20'),
        makeOrder('o1', 20000, '2026-11-01'),
        makeOrder('o2', 20000, '2026-11-10'),
        makeOrder('o3', 100000, '2026-12-15'),
      ],
      payments: [
        makePayment('p0', 10000, '2026-10-22'),
        makePayment('p1', 20000, '2026-11-02'),
        makePayment('p2', 20000, '2026-11-12'),
      ],
      promises: [],
      now: NOW,
    });
    expect(overLimit.level).toBe('high');
    expect(overLimit.reasons[0]).toContain('credit limit');
  });

  it('marks partial payments as partly_kept and clears warnings on advance/zero balance', () => {
    const partial = evaluatePaymentPattern({
      customerName: 'Part',
      currentBalancePaise: 20000,
      creditLimitPaise: null,
      orders: [
        makeOrder('o1', 20000, '2026-11-01'),
        makeOrder('o2', 20000, '2026-11-10'),
        makeOrder('o3', 30000, '2026-12-10'),
      ],
      payments: [
        makePayment('p1', 20000, '2026-11-02'),
        makePayment('p2', 20000, '2026-11-12'),
        makePayment('p3', 10000, '2026-12-18'),
      ],
      promises: [makePromise('pr1', 30000, '2026-12-19', '2026-12-12')],
      now: NOW,
    });
    expect(partial.judgedPromises[0]?.computedStatus).toBe('partly_kept');
    expect(partial.judgedPromises[0]?.remainingPaise).toBe(20000);

    const advance = evaluatePaymentPattern({
      customerName: 'Adv',
      currentBalancePaise: -5000,
      creditLimitPaise: 10000,
      orders: [
        makeOrder('o1', 20000, '2026-10-01'),
        makeOrder('o2', 20000, '2026-10-05'),
        makeOrder('o3', 20000, '2026-10-10'),
      ],
      payments: [makePayment('p1', 65000, '2026-10-12')],
      promises: [makePromise('pr1', 20000, '2026-10-05', '2026-10-02')],
      now: NOW,
    });
    expect(advance.level).toBe('normal');
    expect(advance.stats.oldestUnpaidDays).toBe(0);
  });

  it('clears missed-promise warnings after the customer fully settles their balance', () => {
    const settled = evaluatePaymentPattern({
      customerName: 'Anil',
      currentBalancePaise: 0,
      creditLimitPaise: null,
      orders: [
        makeOrder('o1', 30000, '2026-11-01'),
        makeOrder('o2', 30000, '2026-12-01'),
        makeOrder('o3', 50000, '2026-12-10'),
      ],
      payments: [
        makePayment('p1', 30000, '2026-11-03'),
        makePayment('p2', 80000, '2026-12-22'),
      ],
      promises: [
        makePromise('pr1', 30000, '2026-12-12', '2026-12-05', 'broken'),
        makePromise('pr2', 50000, '2026-12-19', '2026-12-13', 'broken'),
      ],
      now: NOW,
    });

    expect(settled.stats.brokenPromises90d).toBe(0);
    expect(settled.judgedPromises.map((promise) => promise.computedStatus)).toEqual([
      'kept',
      'kept',
    ]);
    expect(settled.reasons.join(' ')).not.toContain('missed promise');
  });

  it('does not auto-break a promise created with a past date and counts 2x rescheduled as broken', () => {
    const res = evaluatePaymentPattern({
      customerName: 'Edge',
      currentBalancePaise: 30000,
      creditLimitPaise: null,
      orders: [
        makeOrder('o1', 10000, '2026-11-01'),
        makeOrder('o2', 10000, '2026-11-05'),
        makeOrder('o3', 30000, '2026-12-10'),
      ],
      payments: [
        makePayment('p1', 10000, '2026-11-02'),
        makePayment('p2', 10000, '2026-11-06'),
      ],
      promises: [
        // Created on Dec 20 with a past date Dec 10 -> not broken automatically
        makePromise('pr-past', 10000, '2026-12-10', '2026-12-20', 'open', 0),
        // Rescheduled twice -> counts as 1 broken promise
        makePromise('pr-resched', 20000, '2026-12-15', '2026-12-01', 'rescheduled', 2),
      ],
      now: NOW,
    });

    expect(res.judgedPromises[0]?.createdWithPastDate).toBe(true);
    expect(res.judgedPromises[0]?.computedStatus).toBe('open');
    expect(res.stats.brokenPromises90d).toBe(1);
    expect(res.level).toBe('watch');
  });

  it('uses IST timezone consistently for date boundaries', () => {
    // 2026-12-19T20:00:00Z is 2026-12-20 01:30 IST
    expect(toIstIsoDate('2026-12-19T20:00:00Z')).toBe('2026-12-20');
  });
});
