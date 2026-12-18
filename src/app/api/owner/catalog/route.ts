import {
  handleCreateOwnerCatalogItem,
  handleGetOwnerCatalog,
} from '@/server/routes/owner-catalog';

export const dynamic = 'force-dynamic';
export const GET = handleGetOwnerCatalog;
export const POST = handleCreateOwnerCatalogItem;
