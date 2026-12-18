import 'server-only';
import {
  createHmac,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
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

interface OwnerJwtHeader {
  alg: 'HS256';
  typ: 'JWT';
}

interface OwnerJwtPayload {
  sub: string;
  shopId: string;
  shopName: string;
  ownerEmail: string;
  jti: string;
  iat: number;
  exp: number;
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

function encodeBase64UrlJson(value: object): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const buf = Buffer.from(segment, 'base64url');
    if (buf.length === 0 || buf.toString('base64url') !== segment) {
      return null;
    }
    return JSON.parse(buf.toString('utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Signs a stateless HS256 JWT containing the authenticated owner's shop claims.
 */
export function signOwnerJwt(
  claims: Omit<AuthenticatedOwnerSession, 'sessionId'> & { sessionId?: string },
  ttlSeconds: number = SESSION_TTL_SECONDS,
): { token: string; expiresAt: Date } {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expSeconds = nowSeconds + ttlSeconds;
  const header: OwnerJwtHeader = { alg: 'HS256', typ: 'JWT' };
  const payload: OwnerJwtPayload = {
    sub: claims.shopId,
    shopId: claims.shopId,
    shopName: claims.shopName,
    ownerEmail: claims.ownerEmail,
    jti: claims.sessionId ?? randomUUID(),
    iat: nowSeconds,
    exp: expSeconds,
  };

  const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
  const signature = createHmac('sha256', env.OWNER_SESSION_SECRET)
    .update(signingInput)
    .digest('base64url');

  return {
    token: `${signingInput}.${signature}`,
    expiresAt: new Date(expSeconds * 1000),
  };
}

/**
 * Verifies an HS256 JWT signature (timing-safe), header algorithm, and expiration.
 */
export function verifyOwnerJwt(token: string): AuthenticatedOwnerSession | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [headerPart, payloadPart, sigPart] = parts;
  if (!headerPart || !payloadPart || !sigPart) {
    return null;
  }

  const header = decodeBase64UrlJson<Partial<OwnerJwtHeader>>(headerPart);
  if (!header || header.alg !== 'HS256' || header.typ !== 'JWT') {
    return null;
  }

  try {
    const signingInput = `${headerPart}.${payloadPart}`;
    const expectedSig = createHmac('sha256', env.OWNER_SESSION_SECRET)
      .update(signingInput)
      .digest();
    const providedSig = Buffer.from(sigPart, 'base64url');

    if (
      providedSig.length !== expectedSig.length ||
      providedSig.toString('base64url') !== sigPart ||
      !timingSafeEqual(providedSig, expectedSig)
    ) {
      return null;
    }
  } catch {
    return null;
  }

  const payload = decodeBase64UrlJson<Partial<OwnerJwtPayload>>(payloadPart);
  if (
    !payload ||
    typeof payload.shopId !== 'string' ||
    !payload.shopId ||
    typeof payload.shopName !== 'string' ||
    !payload.shopName ||
    typeof payload.ownerEmail !== 'string' ||
    !payload.ownerEmail ||
    typeof payload.jti !== 'string' ||
    !payload.jti ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp)
  ) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (payload.exp <= nowSeconds) {
    return null;
  }

  return {
    sessionId: payload.jti,
    shopId: payload.shopId,
    shopName: payload.shopName,
    ownerEmail: payload.ownerEmail,
  };
}

export async function createOwnerSession(claims: {
  shopId: string;
  shopName: string;
  ownerEmail: string;
}): Promise<{
  rawToken: string;
  expiresAt: Date;
}> {
  const { token, expiresAt } = signOwnerJwt(claims);
  return { rawToken: token, expiresAt };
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

function readSessionJwtFromRequest(req: NextRequest): string | null {
  const cookieToken = req.cookies.get(OWNER_SESSION_COOKIE_NAME)?.value?.trim();
  if (cookieToken && cookieToken.length > 0) {
    return cookieToken;
  }

  const authHeader = req.headers.get('authorization')?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearerToken.length > 0) {
      return bearerToken;
    }
  }

  return null;
}

export async function getOptionalOwnerSession(
  req: NextRequest,
): Promise<AuthenticatedOwnerSession | null> {
  const jwt = readSessionJwtFromRequest(req);
  if (!jwt) {
    return null;
  }
  return verifyOwnerJwt(jwt);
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
