import 'server-only';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { requireOwnerSession } from '../auth/owner-session';
import {
  catalogItemCreateSchema,
  catalogItemUpdateSchema,
  type CatalogItemDto,
} from '../contracts';
import { catalogItems, db } from '../db';
import {
  jsonWithRequestId,
  NotFoundError,
  parseJsonBody,
  ValidationError,
  withApiHandler,
} from '../errors';

const uuidSchema = z.string().uuid('Invalid item ID format.');

function toCatalogItemDto(row: typeof catalogItems.$inferSelect): CatalogItemDto {
  return {
    id: row.id,
    canonicalName: row.canonicalName,
    aliases: row.aliases,
    defaultUnit: row.defaultUnit,
    unitPricePaise: row.unitPricePaise,
    isActive: row.isActive,
  };
}

export const handleGetOwnerCatalog = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const rows = await db
      .select()
      .from(catalogItems)
      .where(eq(catalogItems.shopId, session.shopId))
      .orderBy(asc(catalogItems.canonicalName));

    return jsonWithRequestId(
      {
        ok: true,
        items: rows.map(toCatalogItemDto),
        requestId,
      },
      requestId,
      200,
    );
  },
);

export const handleCreateOwnerCatalogItem = withApiHandler(
  async (req, _ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const input = await parseJsonBody(req, catalogItemCreateSchema);

    const inserted = await db
      .insert(catalogItems)
      .values({
        shopId: session.shopId,
        canonicalName: input.canonicalName,
        aliases: input.aliases,
        defaultUnit: input.defaultUnit,
        unitPricePaise: input.unitPricePaise,
        isActive: true,
      })
      .returning();

    const item = inserted[0];
    if (!item) {
      throw new Error('Failed to create catalog item.');
    }

    return jsonWithRequestId(
      {
        ok: true,
        item: toCatalogItemDto(item),
        requestId,
      },
      requestId,
      201,
    );
  },
);

export const handleUpdateOwnerCatalogItem = withApiHandler<{ itemId: string }>(
  async (req, ctx, requestId) => {
    const session = await requireOwnerSession(req);
    const { itemId: rawId } = await ctx.params;
    const parsedId = uuidSchema.safeParse(rawId);
    if (!parsedId.success) {
      throw new ValidationError('Invalid item ID format.');
    }

    const input = await parseJsonBody(req, catalogItemUpdateSchema);

    const updated = await db
      .update(catalogItems)
      .set({
        ...(input.canonicalName !== undefined
          ? { canonicalName: input.canonicalName }
          : {}),
        ...(input.aliases !== undefined ? { aliases: input.aliases } : {}),
        ...(input.defaultUnit !== undefined
          ? { defaultUnit: input.defaultUnit }
          : {}),
        ...(input.unitPricePaise !== undefined
          ? { unitPricePaise: input.unitPricePaise }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(
        and(
          eq(catalogItems.id, parsedId.data),
          eq(catalogItems.shopId, session.shopId),
        ),
      )
      .returning();

    const item = updated[0];
    if (!item) {
      throw new NotFoundError('Catalog item not found.');
    }

    return jsonWithRequestId(
      {
        ok: true,
        item: toCatalogItemDto(item),
        requestId,
      },
      requestId,
      200,
    );
  },
);
