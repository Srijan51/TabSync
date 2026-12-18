import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import {
  assertSpaceBelongsToCustomer,
  buildCustomerSpaceId,
} from '@/memory/spaces';

const dbState = vi.hoisted(() => ({
  customerLookupResult: [] as Array<{
    customer: Record<string, unknown>;
    shopName: string;
  }>,
}));

vi.mock('../db', async () => {
  const schema = await import('../db/schema');
  return {
    ...schema,
    db: {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          innerJoin: vi.fn(() => ({
            where: vi.fn(() => ({
              limit: vi.fn(async () => dbState.customerLookupResult),
            })),
          })),
          where: vi.fn(() => ({
            limit: vi.fn(async () => []),
          })),
        })),
      })),
    },
  };
});

import {
  buildMagicLinkUrl,
  decryptMagicToken,
  encryptMagicToken,
  generateMagicToken,
  hashMagicToken,
  resolveHybridActor,
  resolveRequestBaseUrl,
  safeBuildMagicLinkUrlFromEncrypted,
} from '../auth/magic-link';
import { hashPassword, verifyPassword } from '../auth/owner-session';
import { ForbiddenError, UnauthorizedError } from '../errors';

describe('Auth, Cryptography & Customer Isolation', () => {
  beforeEach(() => {
    dbState.customerLookupResult = [];
  });

  it('hashes and verifies owner passwords using scrypt timing-safe comparison', async () => {
    const hash = await hashPassword('kirana-secret-2026');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('kirana-secret-2026', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
    expect(await verifyPassword('anything', 'invalid-format')).toBe(false);
  });

  it('encrypts, decrypts, and hashes high-entropy Magic Link tokens', () => {
    const token = generateMagicToken();
    const digest = hashMagicToken(token);
    const encrypted = encryptMagicToken(token);

    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(decryptMagicToken(encrypted)).toBe(token);

    const tampered = `${encrypted.slice(0, -2)}xx`;
    expect(() => decryptMagicToken(tampered)).toThrow();
  });

  it('rejects invalid X-Magic-Token and blocks cross-customer ID spoofing', async () => {
    const badReq = {
      headers: new Headers({ 'x-magic-token': 'invalid-token-value-12345' }),
      cookies: { get: () => undefined },
    } as unknown as NextRequest;

    await expect(resolveHybridActor(badReq)).rejects.toThrow(UnauthorizedError);

    dbState.customerLookupResult = [
      {
        shopName: 'Maa Tara Store',
        customer: {
          id: 'cust-A',
          shopId: 'shop-1',
          name: 'Customer A',
          geniffySpaceId: 'shop_shop-1__cust_cust-A',
          cachedBalancePaise: 1000,
        },
      },
    ];

    const spoofReq = {
      headers: new Headers({ 'x-magic-token': 'valid-token-of-customer-a-123456' }),
      cookies: { get: () => undefined },
    } as unknown as NextRequest;

    await expect(resolveHybridActor(spoofReq, 'cust-B')).rejects.toThrow(
      ForbiddenError,
    );

    const validActor = await resolveHybridActor(spoofReq);
    expect(validActor.kind).toBe('customer');
    expect(validActor.customerId).toBe('cust-A');
  });

  it('enforces strict per-customer Geniffy space isolation', () => {
    const spaceA = buildCustomerSpaceId('shop-1', 'cust-A');
    expect(spaceA).toBe('shop_shop-1__cust_cust-A');
    expect(() => assertSpaceBelongsToCustomer(spaceA, 'shop-1', 'cust-A')).not.toThrow();
    expect(() => assertSpaceBelongsToCustomer(spaceA, 'shop-1', 'cust-B')).toThrow();
    expect(() => buildCustomerSpaceId('shop/1', 'cust-A')).toThrow();
  });

  it('derives magic link base URLs from live request headers and fails safely on key mismatch', () => {
    const proxiedReq = {
      headers: new Headers({
        'x-forwarded-host': 'tabsync-demo.vercel.app',
        'x-forwarded-proto': 'https',
      }),
      nextUrl: { origin: 'http://localhost:3000', protocol: 'http:' },
    } as unknown as NextRequest;

    const baseUrl = resolveRequestBaseUrl(proxiedReq);
    expect(baseUrl).toBe('https://tabsync-demo.vercel.app');
    expect(buildMagicLinkUrl('tok_123', baseUrl)).toBe(
      'https://tabsync-demo.vercel.app/c/tok_123',
    );
    expect(safeBuildMagicLinkUrlFromEncrypted('not-a-valid-cipher', baseUrl)).toBe(
      '',
    );
  });
});
