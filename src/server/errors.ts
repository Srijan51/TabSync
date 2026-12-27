import 'server-only';
import { randomUUID } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { ZodError, type z } from 'zod';
import type { ApiErrorCode, ApiErrorResponse } from './contracts';
import { checkApiRateLimit, type RateLimitStatus } from './rate-limit';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly details?: Record<string, string[]>;

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Please sign in to continue.') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission for this action.') {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'The requested record was not found.') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ValidationError extends AppError {
  constructor(
    message = 'Please check the entered details and try again.',
    details?: Record<string, string[]>,
  ) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'This action conflicts with the current record state.') {
    super(409, 'CONFLICT', message);
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds?: number;

  constructor(
    message = 'Too many requests. Please try again later.',
    retryAfterSeconds?: number,
  ) {
    super(429, 'RATE_LIMITED', message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class UnpricedItemsError extends AppError {
  constructor(message = 'Add prices for all unpriced items before confirming.') {
    super(422, 'UNPRICED_ITEMS', message);
  }
}

export class ZeroDueBlockedError extends AppError {
  constructor(message = 'Cannot draft a payment reminder when pending due is zero.') {
    super(422, 'ZERO_DUE_BLOCKED', message);
  }
}

export class MemoryOfflineError extends AppError {
  constructor(message = 'Memory is temporarily offline.') {
    super(503, 'MEMORY_OFFLINE', message);
  }
}

export class LlmUnavailableError extends AppError {
  constructor(
    message = 'Smart drafting is unavailable right now. Please add items manually or try again.',
  ) {
    super(503, 'LLM_UNAVAILABLE', message);
  }
}

export class InternalError extends AppError {
  constructor(message = 'Something went wrong. Please try again.') {
    super(500, 'INTERNAL_ERROR', message);
  }
}

export function resolveRequestId(req?: Request): string {
  const incoming = req?.headers.get('x-request-id')?.trim();
  if (incoming && /^[a-zA-Z0-9_-]{8,128}$/.test(incoming)) {
    return incoming;
  }
  return randomUUID();
}

export function formatZodDetails(error: ZodError): Record<string, string[]> {
  const details: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_root';
    const existing = details[key] ?? [];
    existing.push(issue.message);
    details[key] = existing;
  }
  return details;
}

function extractPgErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) {
    return undefined;
  }
  const record = err as { code?: unknown; cause?: unknown };
  if (typeof record.code === 'string') {
    return record.code;
  }
  if (typeof record.cause === 'object' && record.cause !== null) {
    const causeCode = (record.cause as { code?: unknown }).code;
    if (typeof causeCode === 'string') {
      return causeCode;
    }
  }
  return undefined;
}

export function toSafeErrorResponse(
  err: unknown,
  requestId: string,
): { status: number; body: ApiErrorResponse } {
  if (err instanceof AppError) {
    return {
      status: err.statusCode,
      body: {
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          requestId,
          ...(err.details ? { details: err.details } : {}),
        },
      },
    };
  }

  if (err instanceof ZodError) {
    return {
      status: 400,
      body: {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please check the entered details and try again.',
          requestId,
          details: formatZodDetails(err),
        },
      },
    };
  }

  const pgCode = extractPgErrorCode(err);
  if (pgCode === '23505') {
    return {
      status: 409,
      body: {
        ok: false,
        error: {
          code: 'CONFLICT',
          message: 'A matching record already exists.',
          requestId,
        },
      },
    };
  }
  if (pgCode === '23503') {
    return {
      status: 409,
      body: {
        ok: false,
        error: {
          code: 'CONFLICT',
          message: 'This record is linked to existing ledger history.',
          requestId,
        },
      },
    };
  }
  if (pgCode === '23514' || pgCode === '22P02') {
    return {
      status: 400,
      body: {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid value or identifier provided.',
          requestId,
        },
      },
    };
  }

  const safeLogMessage = err instanceof Error ? err.message : 'Unknown error';
  console.error('[TabSync API Error]', { requestId, message: safeLogMessage });

  return {
    status: 500,
    body: {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
        requestId,
      },
    },
  };
}

export function jsonWithRequestId<T extends object>(
  payload: T,
  requestId: string,
  status = 200,
): NextResponse<T> {
  const response = NextResponse.json(payload, { status });
  response.headers.set('X-Request-ID', requestId);
  return response;
}

export async function parseJsonBody<T>(
  req: Request,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ValidationError('Invalid JSON request body.');
  }
  return schema.parse(raw);
}

export type RouteContext<TParams = Record<string, string>> = {
  params: Promise<TParams>;
};

export function withApiHandler<TParams = Record<string, string>>(
  handler: (
    req: NextRequest,
    context: RouteContext<TParams>,
    requestId: string,
  ) => Promise<NextResponse>,
) {
  return async (
    req: NextRequest,
    context: RouteContext<TParams>,
  ): Promise<NextResponse> => {
    const requestId = resolveRequestId(req);
    let rateLimitStatus: RateLimitStatus | null = null;
    try {
      rateLimitStatus = await checkApiRateLimit(req);
      if (rateLimitStatus && !rateLimitStatus.allowed) {
        throw new RateLimitError(
          'Too many requests. Please try again later.',
          rateLimitStatus.retryAfterSeconds,
        );
      }

      const response = await handler(req, context, requestId);
      if (!response.headers.has('X-Request-ID')) {
        response.headers.set('X-Request-ID', requestId);
      }
      if (rateLimitStatus?.allowed) {
        setRateLimitHeaders(response, rateLimitStatus);
      }
      return response;
    } catch (err) {
      const { status, body } = toSafeErrorResponse(err, requestId);
      const response = NextResponse.json(body, { status });
      response.headers.set('X-Request-ID', requestId);
      if (rateLimitStatus?.allowed) {
        setRateLimitHeaders(response, rateLimitStatus);
      }
      if (err instanceof RateLimitError && err.retryAfterSeconds) {
        response.headers.set('Retry-After', String(err.retryAfterSeconds));
        if (rateLimitStatus && !rateLimitStatus.allowed) {
          setRateLimitHeaders(response, rateLimitStatus);
        }
      }
      return response;
    }
  };
}

function setRateLimitHeaders(
  response: NextResponse,
  status: RateLimitStatus,
): void {
  response.headers.set('X-RateLimit-Limit', String(status.limit));
  response.headers.set('X-RateLimit-Remaining', String(status.remaining));
  response.headers.set(
    'X-RateLimit-Reset',
    String(Math.ceil(status.resetAt / 1000)),
  );
}
