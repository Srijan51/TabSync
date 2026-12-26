import {
  handleDeleteOwnerCustomer,
  handleGetOwnerCustomerDetail,
} from '@/server/routes/owner-customers';

export const dynamic = 'force-dynamic';
export const GET = handleGetOwnerCustomerDetail;
export const DELETE = handleDeleteOwnerCustomer;
