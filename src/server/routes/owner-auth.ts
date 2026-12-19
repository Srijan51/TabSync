import 'server-only';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  createOwnerSession,
  clearOwnerSessionCookie,
  hashPassword,
  requireOwnerSession,
  setOwnerSessionCookie,
  verifyPassword,
} from '../auth/owner-session';
import {
  ownerLoginRequestSchema,
  ownerRegisterRequestSchema,
  type OwnerSessionResponse,
} from '../contracts';
import { db, shops } from '../db';
import {
  ConflictError,
  jsonWithRequestId,
  parseJsonBody,
  UnauthorizedError,
  withApiHandler,
} from '../errors';

async function buildOwnerAuthSuccessResponse(
  shop: { id: string; name: string; ownerEmail: string },
  requestId: string,
  status: number = 200,
): Promise<NextResponse> {
  const { rawToken, expiresAt } = await createOwnerSession({
    shopId: shop.id,
    shopName: shop.name,
    ownerEmail: shop.ownerEmail,
  });

  const payload: OwnerSessionResponse = {
    ok: true,
    authenticated: true,
    shop: {
      id: shop.id,
      name: shop.name,
      ownerEmail: shop.ownerEmail,
    },
    requestId,
  };

  const response = NextResponse.json(payload, { status });
  response.headers.set('X-Request-ID', requestId);
  setOwnerSessionCookie(response, rawToken, expiresAt);
  return response;
}

export const handleOwnerLogin = withApiHandler(async (req, _ctx, requestId) => {
  const input = await parseJsonBody(req, ownerLoginRequestSchema);
  const normalizedEmail = input.email.trim().toLowerCase();

  const rows = await db
    .select({
      id: shops.id,
      name: shops.name,
      ownerEmail: shops.ownerEmail,
      ownerPasswordHash: shops.ownerPasswordHash,
    })
    .from(shops)
    .where(eq(shops.ownerEmail, normalizedEmail))
    .limit(1);

  const shop = rows[0];
  if (!shop) {
    throw new UnauthorizedError('Incorrect email or password.');
  }

  const passwordValid = await verifyPassword(
    input.password,
    shop.ownerPasswordHash,
  );
  if (!passwordValid) {
    throw new UnauthorizedError('Incorrect email or password.');
  }

  return buildOwnerAuthSuccessResponse(shop, requestId, 200);
});

export const handleOwnerRegister = withApiHandler(
  async (req, _ctx, requestId) => {
    const input = await parseJsonBody(req, ownerRegisterRequestSchema);
    const normalizedEmail = input.email.trim().toLowerCase();
    const shopName = input.shopName.trim();

    const existing = await db
      .select({ id: shops.id })
      .from(shops)
      .where(eq(shops.ownerEmail, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictError(
        'An account with this email already exists. Please sign in instead.',
      );
    }

    const passwordHash = await hashPassword(input.password);

    let created:
      | { id: string; name: string; ownerEmail: string }
      | undefined;

    try {
      const inserted = await db
        .insert(shops)
        .values({
          name: shopName,
          ownerEmail: normalizedEmail,
          ownerPasswordHash: passwordHash,
        })
        .returning({
          id: shops.id,
          name: shops.name,
          ownerEmail: shops.ownerEmail,
        });
      created = inserted[0];
    } catch (err) {
      const pgCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? (err as { code?: unknown }).code
          : undefined;
      if (pgCode === '23505') {
        throw new ConflictError(
          'An account with this email already exists. Please sign in instead.',
        );
      }
      throw err;
    }

    if (!created) {
      throw new Error('Failed to create shop account.');
    }

    return buildOwnerAuthSuccessResponse(created, requestId, 201);
  },
);

export const handleOwnerLogout = withApiHandler(async (_req, _ctx, requestId) => {
  const response = jsonWithRequestId(
    { ok: true, authenticated: false, requestId },
    requestId,
    200,
  );
  clearOwnerSessionCookie(response);
  return response;
});

export const handleOwnerSession = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const payload: OwnerSessionResponse = {
      ok: true,
      authenticated: true,
      shop: {
        id: session.shopId,
        name: session.shopName,
        ownerEmail: session.ownerEmail,
      },
      requestId,
    };
    return jsonWithRequestId(payload, requestId, 200);
  },
);
