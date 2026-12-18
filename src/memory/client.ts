import 'server-only';
import { Geniffy, GeniffyError } from 'geniffy';
import { env } from '@/server/env';

export const GENIFFY_BRIEFING_TIMEOUT_MS = 3_500;
export const GENIFFY_MUTATION_TIMEOUT_MS = 5_000;
export const GENIFFY_HEALTH_TIMEOUT_MS = 2_500;

let cachedReadClient: Geniffy | null = null;
let cachedWriteClient: Geniffy | null = null;
let cachedApiKeySnapshot: string | undefined;
let cachedBaseUrlSnapshot: string | undefined;

export function isMemoryConfigured(): boolean {
  return Boolean(env.GENIFFY_API_KEY && env.GENIFFY_API_KEY.trim().length > 0);
}

function ensureClients(): { read: Geniffy; write: Geniffy } {
  const apiKey = env.GENIFFY_API_KEY?.trim();
  if (!apiKey) {
    throw new GeniffyError('GENIFFY_API_KEY is not configured.', {
      code: 'MEMORY_UNCONFIGURED',
    });
  }
  const baseURL = env.GENIFFY_BASE_URL?.trim() || undefined;

  if (
    !cachedReadClient ||
    !cachedWriteClient ||
    cachedApiKeySnapshot !== apiKey ||
    cachedBaseUrlSnapshot !== baseURL
  ) {
    cachedReadClient = new Geniffy({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
      timeout: GENIFFY_BRIEFING_TIMEOUT_MS - 250,
      maxRetries: 0,
      integration: 'tabsync/0.1.0',
    });

    cachedWriteClient = new Geniffy({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
      timeout: GENIFFY_MUTATION_TIMEOUT_MS - 250,
      maxRetries: 0,
      integration: 'tabsync/0.1.0',
    });

    cachedApiKeySnapshot = apiKey;
    cachedBaseUrlSnapshot = baseURL;
  }

  return { read: cachedReadClient, write: cachedWriteClient };
}

export function getGeniffyReadClient(): Geniffy {
  return ensureClients().read;
}

export function getGeniffyWriteClient(): Geniffy {
  return ensureClients().write;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new GeniffyError(`Geniffy ${label} timed out after ${timeoutMs}ms`, {
              code: 'ETIMEDOUT',
            }),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export interface GeniffyErrorInfo {
  message: string;
  requestId: string | null;
  status?: number;
  code?: string;
}

export function extractGeniffyErrorInfo(err: unknown): GeniffyErrorInfo {
  if (err instanceof GeniffyError) {
    if (err.requestId) {
      console.error('[Geniffy SDK Error]', {
        geniffyRequestId: err.requestId,
        status: err.status,
        code: err.code,
        message: err.message,
      });
    }
    return {
      message: err.message,
      requestId: err.requestId ?? null,
      status: err.status,
      code: err.code,
    };
  }

  const message = err instanceof Error ? err.message : 'Unknown Geniffy error';
  return {
    message,
    requestId: null,
  };
}

export async function checkMemoryHealth(): Promise<'online' | 'offline'> {
  if (!isMemoryConfigured()) {
    return 'offline';
  }
  try {
    const client = getGeniffyReadClient();
    await withTimeout(client.me(), GENIFFY_HEALTH_TIMEOUT_MS, 'health');
    return 'online';
  } catch (err) {
    const info = extractGeniffyErrorInfo(err);
    console.warn('[Geniffy Health Offline]', {
      geniffyRequestId: info.requestId,
      message: info.message,
    });
    return 'offline';
  }
}
