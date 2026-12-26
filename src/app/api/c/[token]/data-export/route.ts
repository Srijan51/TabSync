import {
  handleDownloadCustomerExport,
  handleGetCustomerExportPreview,
} from '@/server/routes/customer-data-export';

export const dynamic = 'force-dynamic';
export const GET = handleGetCustomerExportPreview;
export const POST = handleDownloadCustomerExport;
