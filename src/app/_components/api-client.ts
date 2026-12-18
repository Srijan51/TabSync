import type { ApiErrorResponse } from '@/server/contracts';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId: string | null;
  public readonly details?: Record<string, string[]>;

  constructor(params: {
    message: string;
    status: number;
    code: string;
    requestId: string | null;
    details?: Record<string, string[]>;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.details = params.details;
  }
}

export async function apiRequest<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const headerReqId = res.headers.get('x-request-id');
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const errBody = body as Partial<ApiErrorResponse> | null;
    throw new ApiClientError({
      message:
        errBody?.error?.message ??
        'Unable to complete the request. Please try again.',
      status: res.status,
      code: errBody?.error?.code ?? 'INTERNAL_ERROR',
      requestId: errBody?.error?.requestId ?? headerReqId,
      details: errBody?.error?.details,
    });
  }

  return body as T;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
