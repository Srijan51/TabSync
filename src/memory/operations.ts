import 'server-only';
import { NotFoundError as GeniffyNotFoundError } from 'geniffy';
import type { Export as GeniffyExport, Memory as GeniffyMemory } from 'geniffy';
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

export interface CustomerMemoryExport {
  status: 'complete' | 'partial' | 'unavailable';
  historyIncomplete: boolean;
  notes: Array<{
    memoryId: number;
    text: string;
    date: string | null;
    source: string;
    corrected: boolean | null;
    history: Array<{ text: string; date: string | null }>;
  }>;
  events: Array<{
    text: string;
    date: string | null;
    outcome: string | null;
    corrected: boolean;
    history: Array<{ text: string; date: string | null }>;
  }>;
  habits: Array<{
    text: string;
    appliesWhen: string | null;
    reason: string | null;
  }>;
  intentions: Array<{
    text: string;
    status: string;
    date: string | null;
  }>;
}

function memoryDate(memory: GeniffyMemory): string | null {
  return memory.date ?? memory.said_at ?? memory.learned_at ?? null;
}

function unavailableCustomerMemoryExport(): CustomerMemoryExport {
  return {
    status: 'unavailable',
    historyIncomplete: false,
    notes: [],
    events: [],
    habits: [],
    intentions: [],
  };
}

export async function exportCustomerMemory(
  spaceId: string,
  learningInProgress: boolean,
): Promise<CustomerMemoryExport> {
  if (!isMemoryConfigured()) {
    return unavailableCustomerMemoryExport();
  }

  try {
    const client = getGeniffyReadClient().space(spaceId);
    const exported: GeniffyExport = await withTimeout(
      client.export(),
      GENIFFY_MUTATION_TIMEOUT_MS,
      'export',
    );
    let historyIncomplete = false;
    const notes = await Promise.all(
      exported.memories.map(async (memory) => {
        try {
          const detail = await withTimeout(
            client.memories.get(memory.id),
            GENIFFY_MUTATION_TIMEOUT_MS,
            'memories.get',
          );
          const history = detail.history.map((entry) => ({
            text: entry.text,
            date: memoryDate(entry),
          }));
          return {
            memoryId: memory.id,
            text: memory.text,
            date: memoryDate(memory),
            source:
              memory.source?.labels?.source ??
              memory.source?.labels?.kind ??
              memory.source?.kind ??
              'memory',
            corrected: history.length > 0,
            history,
          };
        } catch (err) {
          historyIncomplete = true;
          const info = extractGeniffyErrorInfo(err);
          console.warn('[Customer Data Export] Memory history unavailable', {
            geniffyRequestId: info.requestId,
            code: info.code,
          });
          return {
            memoryId: memory.id,
            text: memory.text,
            date: memoryDate(memory),
            source:
              memory.source?.labels?.source ??
              memory.source?.labels?.kind ??
              memory.source?.kind ??
              'memory',
            corrected: null,
            history: [],
          };
        }
      }),
    );

    return {
      historyIncomplete,
      status:
        learningInProgress ||
        historyIncomplete ||
        exported.sources.some(
          (source) =>
            source.status === 'reading' || source.status === 'waiting',
        )
          ? 'partial'
          : 'complete',
      notes,
      events: (exported.episodes ?? []).map((episode) => ({
        text: episode.what_happened ?? episode.title ?? '',
        date: episode.started_at,
        outcome: episode.outcome,
        corrected: (episode.revised?.length ?? 0) > 0,
        history: (episode.revised ?? []).map((entry) => ({
          text: entry.was ?? '',
          date: entry.at,
        })),
      })),
      habits: (exported.lessons ?? []).flatMap((lesson) =>
        lesson.statement
          ? [
              {
                text: lesson.statement,
                appliesWhen: lesson.applies_when,
                reason: lesson.why,
              },
            ]
          : [],
      ),
      intentions: (exported.intentions ?? []).map((intention) => ({
        text: intention.what ?? '',
        status: intention.status ?? 'open',
        date: intention.at,
      })),
    };
  } catch (err) {
    const info = extractGeniffyErrorInfo(err);
    console.warn('[Customer Data Export] Memory unavailable', {
      geniffyRequestId: info.requestId,
      code: info.code,
    });
    return unavailableCustomerMemoryExport();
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
