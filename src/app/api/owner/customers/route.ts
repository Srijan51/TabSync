import {
  handleCreateOwnerCustomer,
  handleListOwnerCustomers,
} from '@/server/routes/owner-customers';

export const dynamic = 'force-dynamic';
export const GET = handleListOwnerCustomers;
export const POST = handleCreateOwnerCustomer;
