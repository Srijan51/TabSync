import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { customers, db, shops } from '../db';
import { decodeEncryptionKeyBytes, env } from '../env';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../errors';
import { requireOwnerSession } from './owner-session';

const ENCRYPTION_VERSION = 'v1';
const IV_BYTES = 12;

function getMagicLinkKey(): Buffer {
  const key = decodeEncryptionKeyBytes(env.MAGIC_LINK_ENCRYPTION_KEY);
  if (!key) {
    throw new Error('Invalid MAGIC_LINK_ENCRYPTION_KEY configuration.');
  }
  return key;
}

/**
 * Generates a high-entropy 256-bit base64url Magic Link token.
 */
export function generateMagicToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Computes the deterministic 64-character SHA-256 hex lookup digest for a token.
 */
export function hashMagicToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Encrypts a Magic Link token with AES-256-GCM so the Owner can retrieve and copy /c/<token>.
 */
export function encryptMagicToken(rawToken: string): string {
  const key = getMagicLinkKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(rawToken, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [
    ENCRYPTION_VERSION,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

/**
 * Decrypts a stored AES-256-GCM encrypted Magic Link token.
 */
export function decryptMagicToken(encryptedPayload: string): string {
  const parts = encryptedPayload.split('.');
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) {
    throw new Error('Unsupported encrypted magic token format.');
  }
  const [, ivPart, tagPart, ctPart] = parts;
  if (!ivPart || !tagPart || !ctPart) {
    throw new Error('Malformed encrypted magic token payload.');
  }

  const key = getMagicLinkKey();
  const iv = Buffer.from(ivPart, 'base64url');
  const authTag = Buffer.from(tagPart, 'base64url');
  const ciphertext = Buffer.from(ctPart, 'base64url');

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString('utf8');
}

export function resolveRequestBaseUrl(req?: NextRequest): string {
  if (req) {
    const forwardedHost = req.headers
      .get('x-forwarded-host')
      ?.split(',')[0]
      ?.trim();
    const hostHeader = req.headers.get('host')?.split(',')[0]?.trim();
    const host = forwardedHost || hostHeader;

    if (host) {
      const forwardedProto = req.headers
        .get('x-forwarded-proto')
        ?.split(',')[0]
        ?.trim();
      const urlProto = req.nextUrl?.protocol?.replace(/:$/, '');
      const defaultProto =
        host.startsWith('localhost') || host.startsWith('127.0.0.1')
          ? 'http'
          : 'https';
      const proto = forwardedProto || urlProto || defaultProto;
      return `${proto}://${host}`.replace(/\/+$/, '');
    }

    if (req.nextUrl?.origin && req.nextUrl.origin !== 'null') {
      return req.nextUrl.origin.replace(/\/+$/, '');
    }
  }

  return env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '');
}

export function buildMagicLinkUrl(
  rawToken: string,
  baseUrlOverride?: string,
): string {
  const baseUrl = (baseUrlOverride ?? env.NEXT_PUBLIC_APP_URL).replace(
    /\/+$/,
    '',
  );
  return `${baseUrl}/c/${rawToken}`;
}

export function buildMagicLinkUrlFromEncrypted(
  encryptedToken: string,
  baseUrlOverride?: string,
): string {
  return buildMagicLinkUrl(decryptMagicToken(encryptedToken), baseUrlOverride);
}

export function safeBuildMagicLinkUrlFromEncrypted(
  encryptedToken: string,
  baseUrlOverride?: string,
): string {
  try {
    return buildMagicLinkUrlFromEncrypted(encryptedToken, baseUrlOverride);
  } catch {
    return '';
  }
}

export interface ResolvedCustomerContext {
  customer: typeof customers.$inferSelect;
  shopName: string;
}

export async function findCustomerByMagicToken(
  rawToken: string,
): Promise<ResolvedCustomerContext | null> {
  const trimmed = rawToken.trim();
  if (trimmed.length < 16 || trimmed.length > 256) {
    return null;
  }

  const tokenHash = hashMagicToken(trimmed);
  const rows = await db
    .select({
      customer: customers,
      shopName: shops.name,
    })
    .from(customers)
    .innerJoin(shops, eq(customers.shopId, shops.id))
    .where(eq(customers.magicTokenHash, tokenHash))
    .limit(1);

  return rows[0] ?? null;
}

export async function requireCustomerByMagicToken(
  rawToken: string,
): Promise<ResolvedCustomerContext> {
  const resolved = await findCustomerByMagicToken(rawToken);
  if (!resolved) {
    throw new NotFoundError(
      'This shop link is invalid or expired. Please ask your shopkeeper for your link.',
    );
  }
  return resolved;
}

export type HybridActor =
  | {
      kind: 'customer';
      shopId: string;
      customerId: string;
      customer: typeof customers.$inferSelect;
      shopName: string;
    }
  | {
      kind: 'owner';
      shopId: string;
      customerId: string;
      customer: typeof customers.$inferSelect;
      shopName: string;
    };

/**
 * Resolves the authenticated actor for hybrid routes (/api/orders/**).
 * Never trusts a client-supplied customerId when X-Magic-Token is used.
 */
export async function resolveHybridActor(
  req: NextRequest,
  bodyCustomerId?: string,
): Promise<HybridActor> {
  const magicTokenHeader = req.headers.get('x-magic-token')?.trim();
  if (magicTokenHeader) {
    const resolved = await findCustomerByMagicToken(magicTokenHeader);
    if (!resolved) {
      throw new UnauthorizedError('Invalid or expired shop link.');
    }
    if (bodyCustomerId && bodyCustomerId !== resolved.customer.id) {
      throw new ForbiddenError(
        'Cannot access another customer record with this shop link.',
      );
    }
    return {
      kind: 'customer',
      shopId: resolved.customer.shopId,
      customerId: resolved.customer.id,
      customer: resolved.customer,
      shopName: resolved.shopName,
    };
  }

  const session = await requireOwnerSession(req);
  if (!bodyCustomerId) {
    throw new ValidationError('customerId is required for owner orders.');
  }

  const rows = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.id, bodyCustomerId),
        eq(customers.shopId, session.shopId),
      ),
    )
    .limit(1);

  const customer = rows[0];
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }

  return {
    kind: 'owner',
    shopId: session.shopId,
    customerId: customer.id,
    customer,
    shopName: session.shopName,
  };
}
