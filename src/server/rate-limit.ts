import 'server-only';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { lt, sql } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { env } from './env';
import { apiRateLimitBuckets, db } from './db';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const CLEANUP_INTERVAL = HOUR;

type RateLimitRule = {
  bucket: string;
  limit: number;
  windowMs: number;
};

export type RateLimitStatus =
  | {
      allowed: true;
      limit: number;
      remaining: number;
      resetAt: number;
    }
  | {
      allowed: false;
      limit: number;
      remaining: 0;
      resetAt: number;
      retryAfterSeconds: number;
    };

let nextCleanupAt = 0;

function getClientAddress(req: NextRequest): string {
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp && isIP(realIp)) {
    return realIp;
  }

  const forwardedFor = req.headers.get('x-forwarded-for');
  const forwardedIp = forwardedFor?.split(',').at(-1)?.trim();
  return forwardedIp && isIP(forwardedIp) ? forwardedIp : 'unknown';
}

function getAdditionalRules(req: NextRequest): RateLimitRule[] {
  const { pathname } = req.nextUrl;
  if (req.method === 'POST' && pathname === '/api/owner/auth/login') {
    return [{ bucket: 'owner-login', limit: 5, windowMs: 15 * MINUTE }];
  }
  if (req.method === 'POST' && pathname === '/api/owner/auth/register') {
    return [{ bucket: 'owner-register', limit: 5, windowMs: HOUR }];
  }
  if (req.method === 'POST') {
    let aiBucket: string | null = null;
    if (pathname === '/api/orders/draft') {
      aiBucket = 'order-draft';
    } else if (pathname === '/api/orders/clarify') {
      aiBucket = 'order-clarification';
    } else if (pathname === '/api/owner/ocr/extract') {
      aiBucket = 'ocr-extract';
    } else if (/^\/api\/owner\/customers\/[^/]+\/reminder$/.test(pathname)) {
      aiBucket = 'customer-reminder';
    }
    if (aiBucket) {
      return [{ bucket: aiBucket, limit: 10, windowMs: MINUTE }];
    }
  }
  return [];
}

async function consume(
  address: string,
  rule: RateLimitRule,
  now: number,
): Promise<RateLimitStatus> {
  const bucketHash = createHmac('sha256', env.OWNER_SESSION_SECRET)
    .update(`${address}:${rule.bucket}`)
    .digest('hex');
  const startedAt = new Date(now);
  const expiresAt = new Date(now + rule.windowMs);
  const windowExpired = sql`
    ${apiRateLimitBuckets.windowStartedAt} +
      (${rule.windowMs} * interval '1 millisecond') <= ${sql.param(startedAt, apiRateLimitBuckets.windowStartedAt)}
  `;

  const rows = await db
    .insert(apiRateLimitBuckets)
    .values({
      bucketHash,
      windowStartedAt: startedAt,
      hitCount: 1,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: apiRateLimitBuckets.bucketHash,
      set: {
        windowStartedAt: sql`
          CASE WHEN ${windowExpired}
            THEN ${sql.param(startedAt, apiRateLimitBuckets.windowStartedAt)}
            ELSE ${apiRateLimitBuckets.windowStartedAt}
          END
        `,
        hitCount: sql`
          CASE WHEN ${windowExpired}
            THEN 1
            ELSE ${apiRateLimitBuckets.hitCount} + 1
          END
        `,
        expiresAt: sql`
          CASE WHEN ${windowExpired}
            THEN ${sql.param(expiresAt, apiRateLimitBuckets.expiresAt)}
            ELSE ${apiRateLimitBuckets.expiresAt}
          END
        `,
      },
    })
    .returning({
      hitCount: apiRateLimitBuckets.hitCount,
      windowStartedAt: apiRateLimitBuckets.windowStartedAt,
    });

  const bucket = rows[0];
  if (!bucket) {
    throw new Error('Rate limit counter update returned no row.');
  }

  if (now >= nextCleanupAt) {
    nextCleanupAt = now + CLEANUP_INTERVAL;
    await db
      .delete(apiRateLimitBuckets)
      .where(lt(apiRateLimitBuckets.expiresAt, startedAt));
  }

  const resetAt = bucket.windowStartedAt.getTime() + rule.windowMs;
  const remaining = Math.max(0, rule.limit - bucket.hitCount);
  if (bucket.hitCount > rule.limit) {
    return {
      allowed: false,
      limit: rule.limit,
      remaining: 0,
      resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    };
  }

  return {
    allowed: true,
    limit: rule.limit,
    remaining,
    resetAt,
  };
}

export async function checkApiRateLimit(
  req: NextRequest,
): Promise<RateLimitStatus | null> {
  if (req.nextUrl.pathname === '/api/health') {
    return null;
  }

  const now = Date.now();
  const address = getClientAddress(req);
  const generalRule: RateLimitRule = {
    bucket: req.method === 'GET' || req.method === 'HEAD' ? 'api-read' : 'api-write',
    limit: req.method === 'GET' || req.method === 'HEAD' ? 120 : 60,
    windowMs: MINUTE,
  };
  const rules = [generalRule, ...getAdditionalRules(req)];
  let status: RateLimitStatus | null = null;

  for (const rule of rules) {
    const result = await consume(address, rule, now);
    if (!result.allowed) {
      return result;
    }
    if (
      !status ||
      result.remaining / result.limit < status.remaining / status.limit
    ) {
      status = result;
    }
  }

  return status;
}
