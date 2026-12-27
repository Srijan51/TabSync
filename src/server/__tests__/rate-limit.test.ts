import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const dbState = vi.hoisted(() => ({
  buckets: new Map<string, { hitCount: number; windowStartedAt: Date }>(),
}));

vi.mock('../db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../db')>();
  return {
    ...actual,
    db: {
      insert: () => ({
        values: (value: { bucketHash: string; windowStartedAt: Date }) => ({
          onConflictDoUpdate: () => ({
            returning: async () => {
              const previous = dbState.buckets.get(value.bucketHash);
              const next = {
                hitCount: (previous?.hitCount ?? 0) + 1,
                windowStartedAt: previous?.windowStartedAt ?? value.windowStartedAt,
              };
              dbState.buckets.set(value.bucketHash, next);
              return [next];
            },
          }),
        }),
      }),
      delete: () => ({
        where: async () => undefined,
      }),
    },
  };
});

import { withApiHandler } from '../errors';

describe('API rate limiting', () => {
  beforeEach(() => {
    dbState.buckets.clear();
  });

  it('limits login attempts per IP and returns retry headers', async () => {
    const handler = withApiHandler(async () => NextResponse.json({ ok: true }));
    const request = new NextRequest(
      'https://tabsync.test/api/owner/auth/login',
      {
        method: 'POST',
        headers: { 'x-real-ip': '203.0.113.8' },
      },
    );
    const context = { params: Promise.resolve({}) };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await handler(request, context);
      expect(response.status).toBe(200);
      expect(response.headers.get('X-RateLimit-Limit')).toBe('5');
      expect(response.headers.get('X-RateLimit-Remaining')).toBe(
        String(4 - attempt),
      );
    }

    const blocked = await handler(request, context);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
    expect(blocked.headers.get('X-RateLimit-Limit')).toBe('5');
    expect(blocked.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(await blocked.json()).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('leaves the health endpoint available without consuming a bucket', async () => {
    const handler = withApiHandler(async () => NextResponse.json({ ok: true }));
    const request = new NextRequest('https://tabsync.test/api/health');

    const response = await handler(request, { params: Promise.resolve({}) });

    expect(response.status).toBe(200);
    expect(response.headers.has('X-RateLimit-Limit')).toBe(false);
    expect(dbState.buckets.size).toBe(0);
  });

  it('applies the shared read limit across different API paths for the same IP', async () => {
    const handler = withApiHandler(async () => NextResponse.json({ ok: true }));
    const context = { params: Promise.resolve({}) };

    for (let attempt = 0; attempt < 120; attempt += 1) {
      const path = attempt % 2 === 0 ? '/api/owner/today' : '/api/owner/catalog';
      const request = new NextRequest(`https://tabsync.test${path}`, {
        headers: { 'x-real-ip': '203.0.113.9' },
      });
      expect((await handler(request, context)).status).toBe(200);
    }

    const blocked = await handler(
      new NextRequest('https://tabsync.test/api/owner/today', {
        headers: { 'x-real-ip': '203.0.113.9' },
      }),
      context,
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('X-RateLimit-Limit')).toBe('120');
  });
});
