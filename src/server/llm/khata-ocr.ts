import 'server-only';
import { z } from 'zod';
import type {
  CatalogItemDto,
  LanguageCode,
  OcrConfidence,
  OcrEntryKind,
  OcrImageInput,
} from '../contracts';
import { env } from '../env';
import { LlmUnavailableError } from '../errors';
import { stripMarkdownCodeFences } from './provider';

const OCR_TIMEOUT_MS = 25_000;
const OCR_MAX_ATTEMPTS = 2;

export interface OcrCustomerContextItem {
  id: string;
  name: string;
  phone: string;
  balancePaise: number;
  preferredLanguage: LanguageCode;
}

const llmOcrItemSchema = z.object({
  itemQuery: z.string().trim().min(1).max(120),
  quantity: z.number().finite().positive().default(1),
  unit: z.string().trim().min(1).max(20).default('pcs'),
  lineRupees: z.number().finite().nonnegative().nullable().optional(),
});

const llmOcrEntrySchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(20).nullable().optional(),
  matchedCustomerId: z.string().trim().max(64).nullable().optional(),
  preferredLanguage: z.enum(['en', 'bn', 'banglish']).default('en'),
  entryKind: z
    .enum(['opening_balance', 'credit_order', 'payment', 'note_only'])
    .default('opening_balance'),
  amountRupees: z.number().finite().default(0),
  isAdvance: z.boolean().default(false),
  isDelivered: z.boolean().default(false),
  promisedDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  promisedAmountRupees: z.number().finite().nonnegative().nullable().optional(),
  itemsSummary: z.string().trim().max(500).nullable().optional(),
  items: z.array(llmOcrItemSchema).default([]),
  notes: z.string().trim().max(1000).nullable().optional(),
  rawExcerpt: z.string().trim().max(1000).default(''),
  confidence: z.enum(['high', 'medium', 'low']).default('medium'),
  unclearReason: z.string().trim().max(300).nullable().optional(),
});

export const llmOcrOutputSchema = z.object({
  pageSummary: z.string().trim().max(400).default('Khata diary page'),
  entries: z.array(llmOcrEntrySchema).default([]),
});

export type LlmOcrOutput = z.infer<typeof llmOcrOutputSchema>;

export interface NormalizedOcrExtractedItem {
  itemQuery: string;
  quantity: number;
  unit: string;
  linePaise: number | null;
}

export interface NormalizedOcrEntry {
  tempId: string;
  name: string;
  phone: string | null;
  matchedCustomerIdHint: string | null;
  preferredLanguage: LanguageCode;
  entryKind: OcrEntryKind;
  amountPaise: number;
  isAdvance: boolean;
  isDelivered: boolean;
  promisedDate: string | null;
  promisedAmountPaise: number | null;
  itemsSummary: string | null;
  items: NormalizedOcrExtractedItem[];
  notes: string | null;
  rawExcerpt: string;
  confidence: OcrConfidence;
  unclearReason: string | null;
}

export interface KhataOcrExtractionResult {
  pageSummary: string;
  entries: NormalizedOcrEntry[];
}

export interface GeminiVisionCaller {
  (params: {
    apiKey: string;
    model: string;
    systemPrompt: string;
    userPrompt: string;
    images: ReadonlyArray<OcrImageInput>;
  }): Promise<string>;
}

function getTodayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function normalizePhoneCandidate(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  if (digits.length >= 6) {
    return digits;
  }
  return null;
}

export function rupeesToPaiseAbs(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees === 0) {
    return 0;
  }
  return Math.max(0, Math.round(Math.abs(rupees) * 100));
}

function buildOcrSystemPrompt(
  catalog: ReadonlyArray<CatalogItemDto>,
  existingCustomers: ReadonlyArray<OcrCustomerContextItem>,
): string {
  const catalogNames = catalog
    .filter((c) => c.isActive)
    .slice(0, 80)
    .map(
      (c) =>
        `- ${c.canonicalName} (₹${(c.unitPricePaise / 100).toFixed(2)}/${c.defaultUnit}; aliases: ${c.aliases.slice(0, 5).join(', ')})`,
    )
    .join('\n');

  const customerLines = existingCustomers
    .slice(0, 100)
    .map(
      (c) =>
        `- id=${c.id} | ${c.name} | phone=${c.phone} | lang=${c.preferredLanguage}`,
    )
    .join('\n');

  return [
    'You read photos of physical neighbourhood grocery shop khata/diary pages (Kolkata/West Bengal retail).',
    `Today's date in IST (Asia/Kolkata): ${getTodayIstDate()}.`,
    'Handwriting or print may be in English, Bengali script (বাংলা), or Banglish (Bengali written in English letters).',
    'Extract EVERY customer record visible on the uploaded photo(s), matching against the shop customers & catalog below when recognizable.',
    'Rules:',
    '1. Output ONLY valid JSON matching the schema below — never markdown fences or commentary.',
    '2. Customer matching: if the handwritten name/phone matches one of the Known Shop Customers below (including Bengali script vs English spelling or first name + context), set "matchedCustomerId" to their id and keep the exact written name in "name". Never guess if multiple customers share that name.',
    '3. "entryKind":',
    '   - "credit_order": dated items bought on credit/tab (especially when line items with quantities exist)',
    '   - "opening_balance": carried balance / "baki" / "due" / "udhaar" / "advance" / "জমা"',
    '   - "payment": money received / "jama" / "paid" / "দিয়েছে"',
    '   - "note_only": reminder/preference/promise with no rupee amount',
    '4. Whenever grocery items appear (e.g. "5kg Miniket chal, 1L oil"), ALWAYS populate BOTH "itemsSummary" AND structured "items": [{ "itemQuery", "quantity", "unit", "lineRupees" }] using catalog canonical names or clear shorthand.',
    '5. "amountRupees": non-negative INR total written for the entry. If only "Advance" / "জমা" is shown on an opening balance, set "isAdvance": true and keep "amountRupees" positive. If items are listed with no total written, set "amountRupees": 0 so the server prices from the catalog.',
    '6. Payment promise automation: if a repayment date/day is mentioned (e.g. "will pay Sat", "pay 28 Dec", "শনিবার দেবে"), resolve it relative to today IST into "promisedDate" ("YYYY-MM-DD") and set "promisedAmountRupees" if specified (or null). Set "isDelivered": true if marked delivered/given.',
    '7. Never invent phone numbers. If missing, set "phone": null. Flag smudges/cuts/uncertainties with "confidence": "medium" or "low" and explain in "unclearReason".',
    '8. Output JSON schema:',
    '{',
    '  "pageSummary": string,',
    '  "entries": [',
    '    {',
    '      "name": string,',
    '      "phone": string | null,',
    '      "matchedCustomerId": string | null,',
    '      "preferredLanguage": "en" | "bn" | "banglish",',
    '      "entryKind": "opening_balance" | "credit_order" | "payment" | "note_only",',
    '      "amountRupees": number,',
    '      "isAdvance": boolean,',
    '      "isDelivered": boolean,',
    '      "promisedDate": "YYYY-MM-DD" | null,',
    '      "promisedAmountRupees": number | null,',
    '      "itemsSummary": string | null,',
    '      "items": [{ "itemQuery": string, "quantity": number, "unit": string, "lineRupees": number | null }],',
    '      "notes": string | null,',
    '      "rawExcerpt": string,',
    '      "confidence": "high" | "medium" | "low",',
    '      "unclearReason": string | null',
    '    }',
    '  ]',
    '}',
    '',
    'Known Shop Customers:',
    customerLines || '(None yet)',
    '',
    'Shop Catalog Reference:',
    catalogNames || '(No catalog items)',
  ].join('\n');
}

class ModelNotFoundError extends Error {}

async function defaultGeminiVisionCall(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  images: ReadonlyArray<OcrImageInput>;
}): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
    const imageParts = params.images.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64Data.replace(/^data:[^;]+;base64,/, ''),
      },
    }));

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [...imageParts, { text: params.userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (res.status === 404) {
      throw new ModelNotFoundError(`Gemini Vision model ${params.model} returned 404`);
    }
    if (!res.ok) {
      throw new Error(`Gemini Vision HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Empty Gemini Vision response');
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeLlmOcrOutput(
  parsed: LlmOcrOutput,
): KhataOcrExtractionResult {
  const entries: NormalizedOcrEntry[] = parsed.entries.map((entry, idx) => {
    const amountPaise =
      entry.entryKind === 'note_only' ? 0 : rupeesToPaiseAbs(entry.amountRupees);
    const isAdvance =
      entry.isAdvance || (entry.entryKind === 'opening_balance' && entry.amountRupees < 0);

    const items: NormalizedOcrExtractedItem[] = entry.items.map((it) => ({
      itemQuery: it.itemQuery.trim(),
      quantity: it.quantity,
      unit: it.unit.trim(),
      linePaise:
        typeof it.lineRupees === 'number' ? rupeesToPaiseAbs(it.lineRupees) : null,
    }));

    const itemsSummary =
      entry.itemsSummary?.trim() ||
      (items.length > 0
        ? items.map((i) => `${i.quantity} ${i.unit} ${i.itemQuery}`).join(', ')
        : null);

    return {
      tempId: `ocr-entry-${idx + 1}`,
      name: entry.name.trim(),
      phone: normalizePhoneCandidate(entry.phone),
      matchedCustomerIdHint: entry.matchedCustomerId?.trim() || null,
      preferredLanguage: entry.preferredLanguage,
      entryKind: entry.entryKind,
      amountPaise,
      isAdvance,
      isDelivered: entry.isDelivered,
      promisedDate: entry.promisedDate ?? null,
      promisedAmountPaise:
        typeof entry.promisedAmountRupees === 'number' &&
        entry.promisedAmountRupees > 0
          ? rupeesToPaiseAbs(entry.promisedAmountRupees)
          : null,
      itemsSummary,
      items,
      notes: entry.notes?.trim() || null,
      rawExcerpt:
        entry.rawExcerpt.trim() ||
        [entry.name, itemsSummary, entry.notes].filter(Boolean).join(' — '),
      confidence: entry.confidence,
      unclearReason: entry.unclearReason?.trim() || null,
    };
  });

  return {
    pageSummary: parsed.pageSummary,
    entries,
  };
}

/**
 * Extracts structured customer entries from uploaded diary/khata photos
 * exclusively using GEMINI_API_KEY (never using text-drafting LLM_API_KEY).
 */
export async function extractKhataFromImages(params: {
  images: ReadonlyArray<OcrImageInput>;
  catalog: ReadonlyArray<CatalogItemDto>;
  existingCustomers?: ReadonlyArray<OcrCustomerContextItem>;
  hint?: string;
  apiKeyOverride?: string;
  modelOverride?: string;
  caller?: GeminiVisionCaller;
}): Promise<KhataOcrExtractionResult> {
  const apiKey = (params.apiKeyOverride ?? env.GEMINI_API_KEY)?.trim();
  if (!apiKey) {
    throw new LlmUnavailableError(
      'GEMINI_API_KEY is not configured in the server environment for Khata OCR.',
    );
  }

  const primaryModel =
    (params.modelOverride ?? env.GEMINI_OCR_MODEL)?.trim() ||
    'gemini-3.5-flash-lite';
  const modelCandidates = params.caller
    ? [primaryModel]
    : Array.from(
        new Set([
          primaryModel,
          'gemini-3.5-flash-lite',
          'gemini-flash-latest',
          'gemini-3.1-flash-lite-preview',
        ]),
      );

  const systemPrompt = buildOcrSystemPrompt(
    params.catalog,
    params.existingCustomers ?? [],
  );
  const userPrompt = params.hint?.trim()
    ? `Extract all customer entries from these ${params.images.length} khata page photo(s). Shopkeeper note: ${params.hint.trim()}`
    : `Extract all customer entries from these ${params.images.length} khata page photo(s).`;

  const caller = params.caller ?? defaultGeminiVisionCall;
  let lastError: unknown;

  for (const model of modelCandidates) {
    for (let attempt = 1; attempt <= OCR_MAX_ATTEMPTS; attempt += 1) {
      try {
        const rawText = await caller({
          apiKey,
          model,
          systemPrompt,
          userPrompt,
          images: params.images,
        });
        const cleaned = stripMarkdownCodeFences(rawText);
        const parsedJson: unknown = JSON.parse(cleaned);
        const validated = llmOcrOutputSchema.parse(parsedJson);
        return normalizeLlmOcrOutput(validated);
      } catch (err) {
        lastError = err;
        if (err instanceof ModelNotFoundError) {
          break;
        }
      }
    }
  }

  const safeMsg =
    lastError instanceof Error ? lastError.message : 'Gemini Vision OCR failed';
  console.error('[TabSync Khata OCR Unavailable]', {
    model: primaryModel,
    message: safeMsg,
  });
  throw new LlmUnavailableError(
    'Could not read the uploaded photo with Gemini Vision right now. Please try again or enter details manually.',
  );
}
