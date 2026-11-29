import { requirePageUser } from '@/lib/data/auth';
import { listAuditLogs } from '@/lib/data/queries';
import { AdminAuditClient } from '@/components/admin/AdminAuditClient';

export const dynamic = 'force-dynamic';

export default async function AdminAuditPage() {
  await requirePageUser(['admin']);
  const logs = await listAuditLogs(200);

  return <AdminAuditClient initialLogs={logs} />;
}
