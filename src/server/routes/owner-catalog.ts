import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { requireOwnerSession } from '../auth/owner-session';
import {
  catalogItemCreateSchema,
  type CatalogItemDto,
} from '../contracts';
import { catalogItems, db } from '../db';
import {
  jsonWithRequestId,
  parseJsonBody,
  withApiHandler,
} from '../errors';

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
