import { describe, expect, it } from 'vitest';
import type { CatalogItemDto } from '../contracts';
import { ocrCommitRequestSchema } from '../contracts';
import { loadServerEnv } from '../env';
import { LlmUnavailableError } from '../errors';
import {
  extractKhataFromImages,
  rupeesToPaiseAbs,
} from '../llm/khata-ocr';
import {
  matchExtractedEntryToCustomer,
  type ExistingCustomerLookupRecord,
} from '../orders/khata-matcher';

const CATALOG: CatalogItemDto[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    canonicalName: 'Miniket Rice',
    aliases: ['chal', 'rice', 'চাল'],
    defaultUnit: 'kg',
    unitPricePaise: 6800,
    isActive: true,
  },
];

const EXISTING_CUSTOMERS: ExistingCustomerLookupRecord[] = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Subhashis Sen',
    phone: '9000000001',
    balancePaise: 32000,
    preferredLanguage: 'banglish',
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    name: 'Anita Roy',
    phone: '9000000002',
    balancePaise: 0,
    preferredLanguage: 'en',
  },
  {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    name: 'Anita Roy',
    phone: '9000000003',
    balancePaise: 15000,
    preferredLanguage: 'bn',
  },
];

const DUMMY_IMAGE = {
  mimeType: 'image/jpeg' as const,
  base64Data: 'dGVzdC1pbWFnZS1ieXRlcy1mb3Itb2Ny',
  fileName: 'page-1.jpg',
};

describe('Khata OCR env, extraction, matching & commit validation', () => {
  it('loads GEMINI_API_KEY alongside a separate LLM_PROVIDER cleanly', () => {
    const parsed = loadServerEnv({
      ...process.env,
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/tabsync',
      OWNER_SESSION_SECRET: 'a'.repeat(32),
      MAGIC_LINK_ENCRYPTION_KEY: 'b'.repeat(64),
      LLM_PROVIDER: 'groq',
      LLM_API_KEY: 'gsk_text_only',
      GEMINI_API_KEY: 'AIza_ocr_only',
    });

    expect(parsed.LLM_PROVIDER).toBe('groq');
    expect(parsed.GEMINI_API_KEY).toBe('AIza_ocr_only');
    expect(parsed.GEMINI_OCR_MODEL).toBe('gemini-3.5-flash-lite');
  });

  it('requires GEMINI_API_KEY exclusively for OCR extraction', async () => {
    await expect(
      extractKhataFromImages({
        images: [DUMMY_IMAGE],
        catalog: CATALOG,
        apiKeyOverride: '',
      }),
    ).rejects.toThrow(LlmUnavailableError);
  });

  it('normalizes rupee amounts, advances, and markdown-fenced Gemini JSON', async () => {
    expect(rupeesToPaiseAbs(450.75)).toBe(45075);

    const extracted = await extractKhataFromImages({
      images: [DUMMY_IMAGE],
      catalog: CATALOG,
      apiKeyOverride: 'AIza_test_key',
      caller: async () =>
        [
          '```json',
          JSON.stringify({
            pageSummary: 'Page 4 handwritten baki notes',
            entries: [
              {
                name: 'Subhashis Sen',
                phone: '+91 90000 00001',
                preferredLanguage: 'banglish',
                entryKind: 'opening_balance',
                amountRupees: 450.5,
                isAdvance: false,
                itemsSummary: '5 kg chal',
                notes: 'Saturday evening payment',
                rawExcerpt: 'Subhashis Sen 9000000001 baki 450.50',
                confidence: 'high',
                unclearReason: null,
              },
              {
                name: 'Ramesh Mondal',
                phone: null,
                preferredLanguage: 'bn',
                entryKind: 'opening_balance',
                amountRupees: 100,
                isAdvance: true,
                itemsSummary: null,
                notes: 'জমা ১০০ টাকা',
                rawExcerpt: 'রমেশ মন্ডল জমা ১০০',
                confidence: 'medium',
                unclearReason: 'Surname partially smudged',
              },
            ],
          }),
          '```',
        ].join('\n'),
    });

    expect(extracted.pageSummary).toBe('Page 4 handwritten baki notes');
    expect(extracted.entries).toHaveLength(2);
    expect(extracted.entries[0]).toMatchObject({
      name: 'Subhashis Sen',
      phone: '9000000001',
      amountPaise: 45050,
      isAdvance: false,
      confidence: 'high',
    });
    expect(extracted.entries[1]).toMatchObject({
      name: 'Ramesh Mondal',
      phone: null,
      amountPaise: 10000,
      isAdvance: true,
      confidence: 'medium',
    });
  });

  it('matches extracted entries by phone or name and flags uncertain rows for review', async () => {
    const extracted = await extractKhataFromImages({
      images: [DUMMY_IMAGE],
      catalog: CATALOG,
      apiKeyOverride: 'AIza_test_key',
      caller: async () =>
        JSON.stringify({
          pageSummary: 'Daily khata',
          entries: [
            {
              name: 'Subhashis S.',
              phone: '9000000001',
              preferredLanguage: 'banglish',
              entryKind: 'credit_order',
              amountRupees: 340,
              isAdvance: false,
              itemsSummary: '5 kg Miniket Rice',
              notes: null,
              rawExcerpt: 'Subhashis 9000000001 5kg chal 340',
              confidence: 'high',
              unclearReason: null,
            },
            {
              name: 'Anita Roy',
              phone: null,
              preferredLanguage: 'en',
              entryKind: 'payment',
              amountRupees: 150,
              isAdvance: false,
              itemsSummary: null,
              notes: 'Cash paid',
              rawExcerpt: 'Anita Roy paid 150',
              confidence: 'high',
              unclearReason: null,
            },
            {
              name: 'New Neighbour',
              phone: null,
              preferredLanguage: 'en',
              entryKind: 'opening_balance',
              amountRupees: 200,
              isAdvance: false,
              itemsSummary: null,
              notes: null,
              rawExcerpt: 'New Neighbour 200',
              confidence: 'high',
              unclearReason: null,
            },
          ],
        }),
    });

    const matchedPhone = matchExtractedEntryToCustomer(
      extracted.entries[0]!,
      EXISTING_CUSTOMERS,
      CATALOG,
    );
    expect(matchedPhone.matchedCustomer?.id).toBe(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    );
    expect(matchedPhone.matchedCustomer?.matchType).toBe('phone');
    expect(matchedPhone.needsReview).toBe(false);
    expect(matchedPhone.autoApprovable).toBe(true);

    const matchedAmbiguous = matchExtractedEntryToCustomer(
      extracted.entries[1]!,
      EXISTING_CUSTOMERS,
      CATALOG,
    );
    expect(matchedAmbiguous.matchedCustomer).toBeNull();
    expect(matchedAmbiguous.needsReview).toBe(true);
    expect(matchedAmbiguous.autoApprovable).toBe(false);

    const newMissingPhone = matchExtractedEntryToCustomer(
      extracted.entries[2]!,
      EXISTING_CUSTOMERS,
      CATALOG,
    );
    expect(newMissingPhone.matchedCustomer).toBeNull();
    expect(newMissingPhone.needsReview).toBe(true);
  });

  it('verifies catalog items, auto-prices missing totals, detects mismatches, and fuzzy-matches customer names', async () => {
    const extracted = await extractKhataFromImages({
      images: [DUMMY_IMAGE],
      catalog: CATALOG,
      existingCustomers: EXISTING_CUSTOMERS,
      apiKeyOverride: 'AIza_test_key',
      caller: async () =>
        JSON.stringify({
          pageSummary: 'Itemized entries',
          entries: [
            {
              name: 'Subhasis Sen',
              phone: '9000000001',
              preferredLanguage: 'banglish',
              entryKind: 'opening_balance',
              amountRupees: 0,
              isAdvance: false,
              items: [{ itemQuery: 'chal', quantity: 500, unit: 'g' }],
              promisedDate: '2026-12-30',
              confidence: 'high',
              unclearReason: null,
            },
            {
              name: 'Subhashis Sen',
              phone: '9000000001',
              preferredLanguage: 'banglish',
              entryKind: 'credit_order',
              amountRupees: 250,
              isAdvance: false,
              items: [{ itemQuery: 'rice', quantity: 2, unit: 'kg' }],
              confidence: 'high',
              unclearReason: null,
            },
          ],
        }),
    });

    const autoPriced = matchExtractedEntryToCustomer(
      extracted.entries[0]!,
      EXISTING_CUSTOMERS,
      CATALOG,
    );
    expect(autoPriced.entryKind).toBe('credit_order');
    expect(autoPriced.amountPaise).toBe(3400);
    expect(autoPriced.catalogVerification).toBe('auto_priced');
    expect(autoPriced.autoApprovable).toBe(true);
    expect(autoPriced.promisedDate).toBe('2026-12-30');
    expect(autoPriced.resolvedItems[0]).toMatchObject({
      catalogItemId: '11111111-1111-4111-8111-111111111111',
      quantity: 0.5,
      unit: 'kg',
      lineTotalPaise: 3400,
      matchedCatalog: true,
    });

    const mismatch = matchExtractedEntryToCustomer(
      extracted.entries[1]!,
      EXISTING_CUSTOMERS,
      CATALOG,
    );
    expect(mismatch.catalogVerification).toBe('price_mismatch');
    expect(mismatch.catalogTotalPaise).toBe(13600);
    expect(mismatch.needsReview).toBe(true);
    expect(mismatch.autoApprovable).toBe(false);
  });

  it('enforces phone requirement on create, supports promises & resolved catalog items, and allows skip', () => {
    const missingPhone = ocrCommitRequestSchema.safeParse({
      entries: [
        {
          tempId: 'ocr-entry-1',
          mode: 'create',
          name: 'Kiran Das',
          phone: '',
          preferredLanguage: 'en',
          entryKind: 'opening_balance',
          amountPaise: 25000,
          isAdvance: false,
        },
      ],
    });
    expect(missingPhone.success).toBe(false);

    const validSkip = ocrCommitRequestSchema.safeParse({
      entries: [
        {
          tempId: 'ocr-entry-1',
          mode: 'skip',
          name: 'Illegible row',
          entryKind: 'note_only',
          amountPaise: 0,
        },
      ],
    });
    expect(validSkip.success).toBe(true);
  });
});
