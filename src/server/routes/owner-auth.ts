import 'server-only';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  createOwnerSession,
  clearOwnerSessionCookie,
  requireOwnerSession,
  setOwnerSessionCookie,
  verifyPassword,
} from '../auth/owner-session';
import {
  ownerLoginRequestSchema,
  type OwnerSessionResponse,
} from '../contracts';
import { db, shops } from '../db';
import {
  jsonWithRequestId,
  parseJsonBody,
  UnauthorizedError,
  withApiHandler,
} from '../errors';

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

  const response = NextResponse.json(payload, { status: 200 });
  response.headers.set('X-Request-ID', requestId);
  setOwnerSessionCookie(response, rawToken, expiresAt);
  return response;
});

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
