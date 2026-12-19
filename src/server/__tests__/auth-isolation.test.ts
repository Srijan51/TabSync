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
import {
  createOwnerSession,
  hashPassword,
  OWNER_SESSION_COOKIE_NAME,
  requireOwnerSession,
  signOwnerJwt,
  verifyOwnerJwt,
  verifyPassword,
} from '../auth/owner-session';
import { ownerRegisterRequestSchema } from '../contracts';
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

  it('signs and verifies stateless HS256 owner JWTs and rejects tampered or expired tokens', async () => {
    const { rawToken } = await createOwnerSession({
      shopId: 'shop-1',
      shopName: 'Maa Tara Store',
      ownerEmail: 'owner@tabsync.test',
    });

    expect(rawToken.split('.')).toHaveLength(3);
    const verified = verifyOwnerJwt(rawToken);
    expect(verified).toMatchObject({
      shopId: 'shop-1',
      shopName: 'Maa Tara Store',
      ownerEmail: 'owner@tabsync.test',
    });
    expect(verified?.sessionId).toBeTruthy();

    // Reject tampered signature
    const tamperedSig = `${rawToken.slice(0, -2)}xx`;
    expect(verifyOwnerJwt(tamperedSig)).toBeNull();

    // Reject alg=none attack
    const [, payloadPart] = rawToken.split('.');
    const algNoneHeader = Buffer.from(
      JSON.stringify({ alg: 'none', typ: 'JWT' }),
    ).toString('base64url');
    expect(verifyOwnerJwt(`${algNoneHeader}.${payloadPart}.`)).toBeNull();

    // Reject expired JWT
    const { token: expiredJwt } = signOwnerJwt(
      {
        shopId: 'shop-1',
        shopName: 'Maa Tara Store',
        ownerEmail: 'owner@tabsync.test',
      },
      -10,
    );
    expect(verifyOwnerJwt(expiredJwt)).toBeNull();

    // Accept JWT from HttpOnly cookie or Authorization Bearer header
    const cookieReq = {
      headers: new Headers(),
      cookies: {
        get: (name: string) =>
          name === OWNER_SESSION_COOKIE_NAME ? { value: rawToken } : undefined,
      },
    } as unknown as NextRequest;
    const fromCookie = await requireOwnerSession(cookieReq);
    expect(fromCookie.shopId).toBe('shop-1');

    const bearerReq = {
      headers: new Headers({ authorization: `Bearer ${rawToken}` }),
      cookies: { get: () => undefined },
    } as unknown as NextRequest;
    const fromBearer = await requireOwnerSession(bearerReq);
    expect(fromBearer.shopId).toBe('shop-1');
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

  it('validates shop registration payloads and rejects mismatched passwords', () => {
    const valid = ownerRegisterRequestSchema.safeParse({
      shopName: 'Lakshmi Stores',
      email: 'lakshmi@shop.test',
      password: 'strong-password-1',
      confirmPassword: 'strong-password-1',
    });
    expect(valid.success).toBe(true);

    const mismatch = ownerRegisterRequestSchema.safeParse({
      shopName: 'Lakshmi Stores',
      email: 'lakshmi@shop.test',
      password: 'strong-password-1',
      confirmPassword: 'different-password',
    });
    expect(mismatch.success).toBe(false);

    const shortPass = ownerRegisterRequestSchema.safeParse({
      shopName: 'Lakshmi Stores',
      email: 'lakshmi@shop.test',
      password: 'short',
      confirmPassword: 'short',
    });
    expect(shortPass.success).toBe(false);
  });
});
