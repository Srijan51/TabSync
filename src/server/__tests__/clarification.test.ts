import { describe, expect, it } from 'vitest';
import type {
  CatalogItemDto,
  ClarificationOptionDto,
} from '../contracts';
import {
  areOrderCandidatesNearlyIdentical,
  candidateToOptionDto,
  detectAmbiguityIntent,
  detectLanguageHint,
  isAmbiguous,
  isPureRepeatPhrase,
  matchFreeTextOption,
  selectUpToTwoOrderDays,
  type CandidateOrderRecord,
} from '../orders/clarification';

const CATALOG: CatalogItemDto[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    canonicalName: 'Aashirvaad Atta',
    aliases: ['atta', 'wheat flour', 'আটা'],
    defaultUnit: 'kg',
    unitPricePaise: 6200,
    isActive: true,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    canonicalName: 'Loose Sugar',
    aliases: ['sugar', 'chini', 'চিনি'],
    defaultUnit: 'kg',
    unitPricePaise: 4800,
    isActive: true,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    canonicalName: 'Tata Sampann Sugar',
    aliases: ['sugar', 'chini', 'চিনি'],
    defaultUnit: 'kg',
    unitPricePaise: 6500,
    isActive: true,
  },
];

function makeOrder(
  overrides: Partial<CandidateOrderRecord> & { orderId: string },
): CandidateOrderRecord {
  return {
    kind: 'order',
    createdAt: new Date('2026-12-20T10:00:00Z'),
    istDayKey: '2026-12-20',
    dateLabel: 'Sat 20 Dec',
    totalPaise: 124000,
    items: [
      {
        catalogItemId: '11111111-1111-4111-8111-111111111111',
        itemName: 'Aashirvaad Atta',
        quantity: 5,
        unit: 'kg',
        unitPricePaise: 6200,
      },
    ],
    hasUnavailableItems: false,
    patternKey: 'biggest_recent',
    ...overrides,
  };
}

describe('Clarifying Question Ambiguity & Habit Engine', () => {
  it('detects ambiguity intent for past_order, time_window, item_variant, and treats explicit dates as clear', () => {
    expect(detectAmbiguityIntent('same as last time', CATALOG)?.ambiguityType).toBe(
      'past_order',
    );
    expect(detectAmbiguityIntent('previous order', CATALOG)?.ambiguityType).toBe(
      'past_order',
    );
    expect(
      detectAmbiguityIntent('repeat my previous order', CATALOG)?.ambiguityType,
    ).toBe('past_order');
    expect(detectAmbiguityIntent('ager moto', CATALOG)?.ambiguityType).toBe(
      'past_order',
    );
    expect(detectAmbiguityIntent('purono order ta dao', CATALOG)?.ambiguityType).toBe(
      'past_order',
    );
    expect(
      detectAmbiguityIntent('আগের অর্ডারটা দিন', CATALOG)?.ambiguityType,
    ).toBe('past_order');
    expect(detectAmbiguityIntent('ditto', CATALOG)?.ambiguityType).toBe(
      'past_order',
    );
    expect(
      detectAmbiguityIntent('same as last week', CATALOG)?.ambiguityType,
    ).toBe('time_window');
    expect(
      detectAmbiguityIntent('plus 2 kg sugar', CATALOG)?.ambiguityType,
    ).toBe('item_variant');
    expect(
      detectAmbiguityIntent('2 kg chini', CATALOG)?.ambiguityType,
    ).toBe('item_variant');

    // Explicit canonical item name or weekday should NOT trigger ambiguity
    expect(detectAmbiguityIntent('plus 2 kg Loose Sugar', CATALOG)).toBeNull();
    expect(detectAmbiguityIntent('same as Saturday', CATALOG)).toBeNull();
    expect(detectAmbiguityIntent('repeat 20 Dec order', CATALOG)).toBeNull();
  });

  it('caps order candidates to at most 2 distinct days', () => {
    const picked = selectUpToTwoOrderDays([
      {
        kind: 'order',
        orderId: 'o3',
        createdAt: new Date('2026-12-24T10:00:00Z'),
        istDayKey: '2026-12-24',
        dateLabel: 'Thu 24 Dec',
        totalPaise: 26000,
        items: [
          {
            catalogItemId: '22222222-2222-4222-8222-222222222222',
            itemName: 'Milk',
            quantity: 2,
            unit: 'L',
            unitPricePaise: 6500,
          },
        ],
        hasUnavailableItems: false,
      },
      {
        kind: 'order',
        orderId: 'o2',
        createdAt: new Date('2026-12-22T10:00:00Z'),
        istDayKey: '2026-12-22',
        dateLabel: 'Tue 22 Dec',
        totalPaise: 32000,
        items: [
          {
            catalogItemId: '33333333-3333-4333-8333-333333333333',
            itemName: 'Eggs',
            quantity: 2,
            unit: 'dozen',
            unitPricePaise: 8400,
          },
        ],
        hasUnavailableItems: false,
      },
      {
        kind: 'order',
        orderId: 'o1',
        createdAt: new Date('2026-12-20T10:00:00Z'),
        istDayKey: '2026-12-20',
        dateLabel: 'Sat 20 Dec',
        totalPaise: 124000,
        items: [
          {
            catalogItemId: '11111111-1111-4111-8111-111111111111',
            itemName: 'Aashirvaad Atta',
            quantity: 5,
            unit: 'kg',
            unitPricePaise: 6200,
          },
        ],
        hasUnavailableItems: false,
      },
    ]);

    expect(picked).toHaveLength(2);
    expect(picked.map((p) => p.orderId)).toEqual(['o3', 'o1']);
    expect(picked.find((p) => p.orderId === 'o1')?.patternKey).toBe(
      'biggest_recent',
    );
  });

  it('returns no_history with 0 candidates and clear with 1 candidate', () => {
    expect(
      isAmbiguous({
        ambiguityType: 'past_order',
        candidates: [],
        habit: null,
        memoryOnline: true,
      }).status,
    ).toBe('no_history');

    const single = makeOrder({ orderId: 'o1' });
    const singleDecision = isAmbiguous({
      ambiguityType: 'past_order',
      candidates: [single],
      habit: null,
      memoryOnline: true,
    });
    expect(singleDecision.status).toBe('clear');
    expect(singleDecision.chosenCandidate).toEqual(single);
  });

  it('treats nearly identical orders (same items and total within 10%) as clear', () => {
    const a = makeOrder({ orderId: 'o1', totalPaise: 100000 });
    const b = makeOrder({
      orderId: 'o2',
      istDayKey: '2026-12-23',
      dateLabel: 'Wed 23 Dec',
      totalPaise: 105000,
      patternKey: 'smallest_recent',
    });

    expect(areOrderCandidatesNearlyIdentical(a, b)).toBe(true);
    const decision = isAmbiguous({
      ambiguityType: 'past_order',
      candidates: [a, b],
      habit: null,
      memoryOnline: true,
    });
    expect(decision.status).toBe('clear');
  });

  it('asks when 2 materially different candidates exist and skips asking after 3 consistent choices', () => {
    const satBig = makeOrder({
      orderId: 'o-sat',
      dateLabel: 'Sat 20 Dec',
      totalPaise: 124000,
      patternKey: 'biggest_recent',
      items: [
        {
          catalogItemId: '11111111-1111-4111-8111-111111111111',
          itemName: 'Aashirvaad Atta',
          quantity: 5,
          unit: 'kg',
          unitPricePaise: 6200,
        },
      ],
    });
    const tueSmall = makeOrder({
      orderId: 'o-tue',
      istDayKey: '2026-12-23',
      dateLabel: 'Tue 23 Dec',
      totalPaise: 26000,
      patternKey: 'smallest_recent',
      items: [
        {
          catalogItemId: '22222222-2222-4222-8222-222222222222',
          itemName: 'Amul Taaza Milk',
          quantity: 2,
          unit: 'L',
          unitPricePaise: 6600,
        },
      ],
    });

    // Streak < 3 -> asks
    const askDecision = isAmbiguous({
      ambiguityType: 'past_order',
      candidates: [tueSmall, satBig],
      habit: {
        ambiguityType: 'past_order',
        preferredPatternKey: 'biggest_recent',
        preferredLabel: 'Sat 20 Dec order',
        consecutiveCount: 2,
        lastChosenOrderId: 'o-sat',
      },
      memoryOnline: true,
    });
    expect(askDecision.status).toBe('ambiguous');
    expect(askDecision.candidates).toHaveLength(2);

    // Streak >= 3 and memory online -> habit shortcut (no question)
    const habitDecision = isAmbiguous({
      ambiguityType: 'past_order',
      candidates: [tueSmall, satBig],
      habit: {
        ambiguityType: 'past_order',
        preferredPatternKey: 'biggest_recent',
        preferredLabel: 'Sat 20 Dec order',
        consecutiveCount: 3,
        lastChosenOrderId: 'o-sat',
      },
      memoryOnline: true,
    });
    expect(habitDecision.status).toBe('habit_shortcut');
    expect(habitDecision.chosenCandidate?.kind).toBe('order');
    if (habitDecision.chosenCandidate?.kind === 'order') {
      expect(habitDecision.chosenCandidate.orderId).toBe('o-sat');
    }

    // Memory offline -> habit shortcuts skipped so it asks cleanly
    const offlineDecision = isAmbiguous({
      ambiguityType: 'past_order',
      candidates: [tueSmall, satBig],
      habit: {
        ambiguityType: 'past_order',
        preferredPatternKey: 'biggest_recent',
        preferredLabel: 'Sat 20 Dec order',
        consecutiveCount: 5,
        lastChosenOrderId: 'o-sat',
      },
      memoryOnline: false,
    });
    expect(offlineDecision.status).toBe('ambiguous');
  });

  it('matches free-text answers in English, Bengali, and Banglish', () => {
    const options: ClarificationOptionDto[] = [
      candidateToOptionDto(
        makeOrder({
          orderId: 'o-sat',
          dateLabel: 'Sat 20 Dec',
          totalPaise: 124000,
          patternKey: 'biggest_recent',
          items: [
            {
              catalogItemId: '11111111-1111-4111-8111-111111111111',
              itemName: 'Aashirvaad Atta',
              quantity: 5,
              unit: 'kg',
              unitPricePaise: 6200,
            },
          ],
        }),
        0,
      ),
      candidateToOptionDto(
        makeOrder({
          orderId: 'o-tue',
          dateLabel: 'Tue 23 Dec',
          totalPaise: 26000,
          patternKey: 'smallest_recent',
          items: [
            {
              catalogItemId: '22222222-2222-4222-8222-222222222222',
              itemName: 'Amul Taaza Milk',
              quantity: 2,
              unit: 'L',
              unitPricePaise: 6600,
            },
          ],
        }),
        1,
      ),
    ];

    expect(matchFreeTextOption('Saturday one', options)?.orderId).toBe('o-sat');
    expect(matchFreeTextOption('প্রথমটা', options)?.orderId).toBe('o-sat');
    expect(matchFreeTextOption('second', options)?.orderId).toBe('o-tue');
    expect(matchFreeTextOption('milk one', options)?.orderId).toBe('o-tue');
    expect(matchFreeTextOption('boro ta', options)?.orderId).toBe('o-sat');
    expect(matchFreeTextOption('something random xyz', options)).toBeNull();
  });

  it('detects pure repeat phrases and language hints accurately', () => {
    expect(isPureRepeatPhrase('same as last time')).toBe(true);
    expect(isPureRepeatPhrase('previous order')).toBe(true);
    expect(isPureRepeatPhrase('please repeat my previous order')).toBe(true);
    expect(isPureRepeatPhrase('same as previous order')).toBe(true);
    expect(isPureRepeatPhrase('ager moto')).toBe(true);
    expect(isPureRepeatPhrase('আগের মতোই')).toBe(true);
    expect(isPureRepeatPhrase('আগের অর্ডারটা দিন')).toBe(true);
    expect(isPureRepeatPhrase('same as last time, plus 2 kg atta')).toBe(false);
    expect(isPureRepeatPhrase('previous order + 2 kg sugar')).toBe(false);

    expect(detectLanguageHint('আগের মতোই')).toBe('bn');
    expect(detectLanguageHint('ager moto chal')).toBe('banglish');
    expect(detectLanguageHint('same as last time')).toBe('en');
  });
});
