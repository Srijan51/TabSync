import { describe, expect, it, vi } from 'vitest';
import type { BriefingResult } from '@/memory/operations';
import type { CatalogItemDto } from '../contracts';
import { loadServerEnv } from '../env';
import { LlmUnavailableError, ValidationError } from '../errors';
import {
  addRecentOrderToBriefing,
  isRepeatOrderIntent,
  mergeRepeatOrderItems,
  parseMultilingualOrder,
  shouldMergeRepeatOrderBasket,
} from '../llm/order-parser';
import { createLlmProvider, type LLMProvider } from '../llm/provider';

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
    canonicalName: 'Fortune Mustard Oil',
    aliases: ['mustard oil', 'sorsher tel', 'tel', 'সর্ষের তেল'],
    defaultUnit: 'L',
    unitPricePaise: 17500,
    isActive: true,
  },
];

const EMPTY_BRIEFING: BriefingResult = {
  ok: true,
  rawText: '',
  wrappedPromptBlock: '',
  hasMemory: false,
  offline: false,
};

describe('Multilingual Order Parser & Edge-Case Guards', () => {
  it('keeps the previous basket when the model extracts only repeat-order additions', () => {
    const previousItems = [
      {
        id: 'previous-rice',
        catalogItemId: '11111111-1111-4111-8111-111111111111',
        itemName: 'Aashirvaad Atta',
        quantity: 2,
        unit: 'kg',
        unitPricePaise: 6200,
        lineTotalPaise: 12400,
        isUnpriced: false,
      },
    ];
    const addedItem = {
      id: 'added-oil',
      catalogItemId: '22222222-2222-4222-8222-222222222222',
      itemName: 'Fortune Mustard Oil',
      quantity: 1,
      unit: 'L',
      unitPricePaise: 17500,
      lineTotalPaise: 17500,
      isUnpriced: false,
    };

    expect(
      shouldMergeRepeatOrderBasket('same as last week, plus 1 L mustard oil'),
    ).toBe(true);
    expect(shouldMergeRepeatOrderBasket('same as last week')).toBe(true);
    expect(
      shouldMergeRepeatOrderBasket('same as last week but without atta'),
    ).toBe(false);
    expect(
      mergeRepeatOrderItems(previousItems, [addedItem]).map((item) => ({
        itemName: item.itemName,
        quantity: item.quantity,
      })),
    ).toEqual([
      { itemName: 'Aashirvaad Atta', quantity: 2 },
      { itemName: 'Fortune Mustard Oil', quantity: 1 },
    ]);
  });

  it('uses the latest ledger order when the customer asks for the same order as last week', async () => {
    const briefing = addRecentOrderToBriefing(
      {
        ok: false,
        rawText: '',
        wrappedPromptBlock: '',
        hasMemory: false,
        offline: true,
      },
      {
        date: '19 Dec 2026',
        items: [{ quantity: '2.000', unit: 'kg', itemName: 'Aashirvaad Atta' }],
      },
    );
    let capturedUserPrompt = '';
    const provider: LLMProvider = {
      providerName: 'groq',
      async generateText() {
        return '';
      },
      async generateStructuredJson(opts) {
        capturedUserPrompt = opts.userPrompt;
        return opts.schema.parse({
          detectedLanguage: 'en',
          draftedFromMemory: true,
          warnings: [],
          items: [{ itemQuery: 'atta', quantity: 2, unit: 'kg' }],
        });
      },
    };

    const result = await parseMultilingualOrder({
      rawInputText: 'same as last week',
      catalog: CATALOG,
      memoryBriefing: briefing,
      llmProvider: provider,
    });

    expect(isRepeatOrderIntent('same as last week')).toBe(true);
    expect(capturedUserPrompt).toContain(
      'Most recent confirmed order from the shop ledger (19 Dec 2026)',
    );
    expect(result.items[0]).toMatchObject({
      itemName: 'Aashirvaad Atta',
      quantity: 2,
      unitPricePaise: 6200,
    });
    expect(result.draftedFromMemory).toBe(true);
    expect(result.memoryOfflineFallback).toBe(true);
  });

  it('wraps Geniffy memory inside <memory> tags and prices Bengali/metric items deterministically', async () => {
    let capturedUserPrompt = '';
    const mockProvider: LLMProvider = {
      providerName: 'gemini',
      async generateText() {
        return '';
      },
      async generateStructuredJson(opts) {
        capturedUserPrompt = opts.userPrompt;
        return opts.schema.parse({
          detectedLanguage: 'bn',
          draftedFromMemory: true,
          warnings: [],
          items: [
            { itemQuery: 'আটা', quantity: 500, unit: 'g' },
            { itemQuery: 'sorsher tel', quantity: 2, unit: 'L' },
          ],
        });
      },
    };

    const result = await parseMultilingualOrder({
      rawInputText: 'আগের মতোই, আর ৫০০ গ্রাম আটা',
      catalog: CATALOG,
      memoryBriefing: {
        ok: true,
        rawText: 'Usually takes 2 L mustard oil',
        wrappedPromptBlock: '<memory>\nUsually takes 2 L mustard oil\n</memory>',
        hasMemory: true,
        offline: false,
      },
      llmProvider: mockProvider,
    });

    expect(capturedUserPrompt).toContain('<memory>');
    expect(capturedUserPrompt).toContain('</memory>');
    expect(result.draftedFromMemory).toBe(true);
    expect(result.detectedLanguage).toBe('bn');
    expect(result.items[0]).toMatchObject({
      itemName: 'Aashirvaad Atta',
      quantity: 0.5,
      unit: 'kg',
      lineTotalPaise: 3100,
      isUnpriced: false,
    });
    expect(result.orderTotalPaise).toBe(3100 + 35000);
  });

  it('flags unrecognized items and incompatible unit mismatches as unpriced', async () => {
    const mockProvider: LLMProvider = {
      providerName: 'openai',
      async generateText() {
        return '';
      },
      async generateStructuredJson(opts) {
        return opts.schema.parse({
          detectedLanguage: 'en',
          draftedFromMemory: false,
          warnings: [],
          items: [
            { itemQuery: 'Exotic Saffron Box', quantity: 1, unit: 'box' },
            { itemQuery: 'atta', quantity: 2, unit: 'packet' },
          ],
        });
      },
    };

    const result = await parseMultilingualOrder({
      rawInputText: '1 box exotic saffron, 2 packet atta',
      catalog: CATALOG,
      memoryBriefing: EMPTY_BRIEFING,
      llmProvider: mockProvider,
    });

    expect(result.items.every((item) => item.isUnpriced)).toBe(true);
    expect(result.orderTotalPaise).toBe(0);
    expect(result.warnings.some((w) => w.code === 'UNRECOGNIZED_ITEM')).toBe(true);
    expect(result.warnings.some((w) => w.code === 'UNIT_MISMATCH')).toBe(true);
  });

  it('emits NO_HISTORY_FIRST_TIME when first-time customer asks for "same as last time"', async () => {
    const mockProvider: LLMProvider = {
      providerName: 'anthropic',
      async generateText() {
        return '';
      },
      async generateStructuredJson(opts) {
        return opts.schema.parse({
          detectedLanguage: 'en',
          draftedFromMemory: false,
          warnings: [],
          items: [],
        });
      },
    };

    const result = await parseMultilingualOrder({
      rawInputText: 'same as last time',
      catalog: CATALOG,
      memoryBriefing: EMPTY_BRIEFING,
      llmProvider: mockProvider,
    });

    expect(result.items).toHaveLength(0);
    expect(result.draftedFromMemory).toBe(false);
    expect(result.warnings.some((w) => w.code === 'NO_HISTORY_FIRST_TIME')).toBe(true);
  });

  it('emits MEMORY_OFFLINE warning when memory briefing was offline', async () => {
    const mockProvider: LLMProvider = {
      providerName: 'gemini',
      async generateText() {
        return '';
      },
      async generateStructuredJson(opts) {
        return opts.schema.parse({
          detectedLanguage: 'en',
          draftedFromMemory: false,
          warnings: [],
          items: [{ itemQuery: 'atta', quantity: 2, unit: 'kg' }],
        });
      },
    };

    const result = await parseMultilingualOrder({
      rawInputText: '2 kg atta',
      catalog: CATALOG,
      memoryBriefing: {
        ok: false,
        rawText: '',
        wrappedPromptBlock: '',
        hasMemory: false,
        offline: true,
        errorMessage: 'timeout',
      },
      llmProvider: mockProvider,
    });

    expect(result.memoryOfflineFallback).toBe(true);
    expect(result.warnings.some((w) => w.code === 'MEMORY_OFFLINE')).toBe(true);
    expect(result.orderTotalPaise).toBe(12400);
  });

  it('rejects zero or negative quantities and propagates 503 LlmUnavailableError', async () => {
    const badQtyProvider: LLMProvider = {
      providerName: 'gemini',
      async generateText() {
        return '';
      },
      async generateStructuredJson(opts) {
        return opts.schema.parse({
          detectedLanguage: 'en',
          draftedFromMemory: false,
          warnings: [],
          items: [{ itemQuery: 'atta', quantity: 0, unit: 'kg' }],
        });
      },
    };

    await expect(
      parseMultilingualOrder({
        rawInputText: '0 kg atta',
        catalog: CATALOG,
        memoryBriefing: EMPTY_BRIEFING,
        llmProvider: badQtyProvider,
      }),
    ).rejects.toThrow(ValidationError);

    const offlineProvider: LLMProvider = {
      providerName: 'gemini',
      async generateText() {
        throw new LlmUnavailableError();
      },
      async generateStructuredJson() {
        throw new LlmUnavailableError();
      },
    };

    await expect(
      parseMultilingualOrder({
        rawInputText: '2 kg atta',
        catalog: CATALOG,
        memoryBriefing: EMPTY_BRIEFING,
        llmProvider: offlineProvider,
      }),
    ).rejects.toThrow(LlmUnavailableError);
  });

  it('supports groq via LLM_PROVIDER=groq using OpenAI-compatible chat completions', async () => {
    const parsedEnv = loadServerEnv({
      ...process.env,
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/tabsync',
      OWNER_SESSION_SECRET: 'a'.repeat(32),
      MAGIC_LINK_ENCRYPTION_KEY: 'b'.repeat(64),
      LLM_PROVIDER: 'groq',
      LLM_API_KEY: 'gsk_test_key_123',
      LLM_MODEL: 'openai/gpt-oss-120b',
    });

    expect(parsedEnv.LLM_PROVIDER).toBe('groq');
    expect(parsedEnv.LLM_MODEL).toBe('openai/gpt-oss-120b');

    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Please pay at your convenience.' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );

    vi.stubGlobal('fetch', fetchMock);
    try {
      const groqProvider = createLlmProvider(
        parsedEnv.LLM_PROVIDER,
        parsedEnv.LLM_API_KEY ?? '',
        parsedEnv.LLM_MODEL,
      );
      const text = await groqProvider.generateText({
        systemPrompt: 'sys',
        userPrompt: 'usr',
      });
      expect(text).toBe('Please pay at your convenience.');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] ?? [];
      expect(calledUrl).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(JSON.parse(String(calledInit?.body))).toMatchObject({
        model: 'openai/gpt-oss-120b',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves LLM referenceIntent and triggers NO_HISTORY_FIRST_TIME on unseen repeat phrasing', async () => {
    const paraphraseProvider: LLMProvider = {
      providerName: 'gemini',
      async generateText() {
        return '';
      },
      async generateStructuredJson(opts) {
        return opts.schema.parse({
          detectedLanguage: 'en',
          draftedFromMemory: false,
          referenceIntent: 'past_order',
          isPureRepeat: true,
          ambiguousItemQuery: null,
          warnings: [],
          items: [],
        });
      },
    };

    const result = await parseMultilingualOrder({
      rawInputText: 'send what I bought before',
      catalog: CATALOG,
      memoryBriefing: EMPTY_BRIEFING,
      llmProvider: paraphraseProvider,
    });

    expect(result.referenceIntent).toBe('past_order');
    expect(result.isPureRepeat).toBe(true);
    expect(result.warnings.some((w) => w.code === 'NO_HISTORY_FIRST_TIME')).toBe(
      true,
    );
  });
});
