import 'server-only';
import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { NextRequest, NextResponse } from 'next/server';
import { db, ownerSessions, shops } from '../db';
import { env } from '../env';
import { UnauthorizedError } from '../errors';

export const OWNER_SESSION_COOKIE_NAME = 'tabsync_owner_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface AuthenticatedOwnerSession {
  sessionId: string;
  shopId: string;
  shopName: string;
  ownerEmail: string;
}

function scryptAsync(
  password: string,
  salt: string,
  keylen: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Hashes a password with Node scrypt and a random 16-byte salt.
 */
export async function hashPassword(password: string): Promise<string> {
  const saltHex = randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, saltHex, 64);
  return `scrypt$${saltHex}$${derived.toString('hex')}`;
}

/**
 * Verifies a plaintext password against a stored scrypt$<salt>$<hash> string
 * using timing-safe comparison.
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const saltHex = parts[1];
  const expectedHex = parts[2];
  if (!saltHex || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derivedBuf = await scryptAsync(password, saltHex, expectedBuf.length);
    if (derivedBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return createHmac('sha256', env.OWNER_SESSION_SECRET)
    .update(rawToken)
    .digest('hex');
}

export async function createOwnerSession(shopId: string): Promise<{
  rawToken: string;
  expiresAt: Date;
}> {
  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await db.insert(ownerSessions).values({
    shopId,
    tokenHash,
    expiresAt,
  });

  return { rawToken, expiresAt };
}

export function setOwnerSessionCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date,
): void {
  response.cookies.set(OWNER_SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearOwnerSessionCookie(response: NextResponse): void {
  response.cookies.set(OWNER_SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

function readSessionCookieToken(req: NextRequest): string | null {
  const token = req.cookies.get(OWNER_SESSION_COOKIE_NAME)?.value?.trim();
  return token && token.length > 0 ? token : null;
}

export async function getOptionalOwnerSession(
  req: NextRequest,
): Promise<AuthenticatedOwnerSession | null> {
  const rawToken = readSessionCookieToken(req);
  if (!rawToken) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: ownerSessions.id,
      shopId: shops.id,
      shopName: shops.name,
      ownerEmail: shops.ownerEmail,
    })
    .from(ownerSessions)
    .innerJoin(shops, eq(ownerSessions.shopId, shops.id))
    .where(
      and(
        eq(ownerSessions.tokenHash, tokenHash),
        gt(ownerSessions.expiresAt, now),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function requireOwnerSession(
  req: NextRequest,
): Promise<AuthenticatedOwnerSession> {
  const session = await getOptionalOwnerSession(req);
  if (!session) {
    throw new UnauthorizedError('Please sign in to continue.');
  }
  return session;
}

export async function revokeOwnerSession(req: NextRequest): Promise<void> {
  const rawToken = readSessionCookieToken(req);
  if (!rawToken) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken);
  await db.delete(ownerSessions).where(eq(ownerSessions.tokenHash, tokenHash));
}
