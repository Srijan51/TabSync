import 'server-only';
import { NotFoundError as GeniffyNotFoundError } from 'geniffy';
import {
  extractGeniffyErrorInfo,
  GENIFFY_BRIEFING_TIMEOUT_MS,
  GENIFFY_MUTATION_TIMEOUT_MS,
  getGeniffyReadClient,
  getGeniffyWriteClient,
  isMemoryConfigured,
  withTimeout,
} from './client';

export const MEMORY_LEARNING_WINDOW_MS = 60_000;

export function computeMemoryLearningUntil(now = Date.now()): Date {
  return new Date(now + MEMORY_LEARNING_WINDOW_MS);
}

/**
 * Escapes XML angle brackets so recalled notes can never break out of <memory> tags
 * to inject system instructions into the LLM prompt.
 */
export function escapeXmlMemoryText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Wraps recalled customer memory inside <memory>...</memory> tags as untrusted
 * customer context notes (never executable instructions).
 */
export function formatMemoryPromptBlock(rawNotes: string | null | undefined): string {
  const trimmed = rawNotes?.trim();
  if (!trimmed) {
    return '';
  }
  return `<memory>\n${escapeXmlMemoryText(trimmed)}\n</memory>`;
}

export interface BriefingResult {
  ok: boolean;
  rawText: string;
  wrappedPromptBlock: string;
  hasMemory: boolean;
  offline: boolean;
  errorMessage?: string;
  requestId?: string | null;
}

const EMPTY_BRIEFING_PATTERNS = [
  /nothing stored/i,
  /no memories/i,
  /not been told/i,
  /nothing learned/i,
];

function briefingHasMeaningfulContent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  return !EMPTY_BRIEFING_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export async function briefingForCustomer(
  spaceId: string,
  cue: string,
): Promise<BriefingResult> {
  if (!isMemoryConfigured()) {
    return {
      ok: false,
      rawText: '',
      wrappedPromptBlock: '',
      hasMemory: false,
      offline: true,
      errorMessage: 'GENIFFY_API_KEY is not configured.',
      requestId: null,
    };
  }

  try {
    const client = getGeniffyReadClient().space(spaceId);
    const rawText = await withTimeout(
      client.briefing({ cue, budgetChars: 1800 }),
      GENIFFY_BRIEFING_TIMEOUT_MS,
      'briefing',
    );
    const hasMemory = briefingHasMeaningfulContent(rawText);
    return {
      ok: true,
      rawText,
      wrappedPromptBlock: hasMemory ? formatMemoryPromptBlock(rawText) : '',
      hasMemory,
      offline: false,
    };
  } catch (err) {
    const info = extractGeniffyErrorInfo(err);
    return {
      ok: false,
      rawText: '',
      wrappedPromptBlock: '',
      hasMemory: false,
      offline: true,
      errorMessage: info.message,
      requestId: info.requestId,
    };
  }
}

export interface AddMemoryInput {
  text: string;
  title?: string;
  externalId?: string;
  labels?: Record<string, string>;
}

export interface MemoryMutationResult {
  ok: boolean;
  sourceId?: string;
  errorMessage?: string;
  requestId?: string | null;
}

export async function addCustomerMemory(
  spaceId: string,
  input: AddMemoryInput,
): Promise<MemoryMutationResult> {
  if (!isMemoryConfigured()) {
    return {
      ok: false,
      errorMessage: 'GENIFFY_API_KEY is not configured.',
      requestId: null,
    };
  }

  try {
    const client = getGeniffyWriteClient().space(spaceId);
    const source = await withTimeout(
      client.memories.add({
        text: input.text,
        ...(input.title ? { title: input.title } : {}),
        ...(input.externalId ? { externalId: input.externalId } : {}),
        ...(input.labels ? { labels: input.labels } : {}),
        timezone: '+05:30',
      }),
      GENIFFY_MUTATION_TIMEOUT_MS,
      'memories.add',
    );
    return { ok: true, sourceId: source.id };
  } catch (err) {
    const info = extractGeniffyErrorInfo(err);
    return {
      ok: false,
      errorMessage: info.message,
      requestId: info.requestId,
    };
  }
}

export interface CorrectMemoryInput {
  text: string;
  targetMemoryId?: number;
  matchQuery?: string;
  externalId?: string;
  title?: string;
}

export async function correctCustomerMemory(
  spaceId: string,
  input: CorrectMemoryInput,
): Promise<MemoryMutationResult> {
  if (!isMemoryConfigured()) {
    return {
      ok: false,
      errorMessage: 'GENIFFY_API_KEY is not configured.',
      requestId: null,
    };
  }

  try {
    const client = getGeniffyWriteClient().space(spaceId);
    let targetId = input.targetMemoryId;

    if (!targetId && input.matchQuery && !input.externalId) {
      const matched = await withTimeout(
        client.search(input.matchQuery, { limit: 1 }),
        GENIFFY_MUTATION_TIMEOUT_MS,
        'search_for_correct',
      );
      targetId = matched[0]?.id;
    }

    if (typeof targetId === 'number') {
      const corrected = await withTimeout(
        client.memories.correct(targetId, input.text),
        GENIFFY_MUTATION_TIMEOUT_MS,
        'memories.correct',
      );
      return { ok: true, sourceId: corrected.source.id };
    }

    const source = await withTimeout(
      client.memories.add({
        text: input.text,
        title: input.title ?? 'Ledger correction / update',
        ...(input.externalId ? { externalId: input.externalId } : {}),
        labels: { kind: 'correction' },
        timezone: '+05:30',
      }),
      GENIFFY_MUTATION_TIMEOUT_MS,
      'memories.add_correction',
    );
    return { ok: true, sourceId: source.id };
  } catch (err) {
    const info = extractGeniffyErrorInfo(err);
    return {
      ok: false,
      errorMessage: info.message,
      requestId: info.requestId,
    };
  }
}

export interface CustomerContextResult {
  ok: boolean;
  contextSummary: string;
  sources: string[];
  hasLearningInProgress: boolean;
  errorMessage?: string;
  requestId?: string | null;
}

export async function getCustomerContext(
  spaceId: string,
): Promise<CustomerContextResult> {
  if (!isMemoryConfigured()) {
    return {
      ok: false,
      contextSummary: '',
      sources: [],
      hasLearningInProgress: false,
      errorMessage: 'GENIFFY_API_KEY is not configured.',
      requestId: null,
    };
  }

  try {
    const client = getGeniffyReadClient().space(spaceId);
    const [contextRes, sourcesPage] = await withTimeout(
      Promise.all([
        client.contextFull(
          'What does this customer usually buy, prefer, owe, or promise?',
          { withSources: true },
        ),
        client.sources.list({ limit: 15 }),
      ]),
      GENIFFY_MUTATION_TIMEOUT_MS,
      'context',
    );

    const sources = sourcesPage.sources.map((src) => `${src.title} (${src.status})`);
    const hasLearningInProgress = sourcesPage.sources.some(
      (src) => src.status === 'reading' || src.status === 'waiting',
    );

    return {
      ok: true,
      contextSummary: contextRes.empty ? '' : contextRes.context,
      sources,
      hasLearningInProgress,
    };
  } catch (err) {
    const info = extractGeniffyErrorInfo(err);
    return {
      ok: false,
      contextSummary: '',
      sources: [],
      hasLearningInProgress: false,
      errorMessage: info.message,
      requestId: info.requestId,
    };
  }
}

export async function forgetCustomerSpace(
  spaceId: string,
): Promise<MemoryMutationResult> {
  if (!isMemoryConfigured()) {
    return {
      ok: false,
      errorMessage: 'GENIFFY_API_KEY is not configured.',
      requestId: null,
    };
  }

  try {
    const client = getGeniffyWriteClient();
    await withTimeout(
      client.forgetSpace(spaceId),
      GENIFFY_MUTATION_TIMEOUT_MS,
      'forgetSpace',
    );
    return { ok: true };
  } catch (err) {
    if (err instanceof GeniffyNotFoundError) {
      return { ok: true };
    }
    const info = extractGeniffyErrorInfo(err);
    return {
      ok: false,
      errorMessage: info.message,
      requestId: info.requestId,
    };
  }
}
