import { CustomerDataExportClient } from '@/app/_components/customer/CustomerDataExportClient';

export default async function CustomerDataPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <CustomerDataExportClient token={token} />;
}
