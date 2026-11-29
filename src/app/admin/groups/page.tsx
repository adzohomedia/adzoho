import { requirePageUser } from '@/lib/data/auth';
import { listGroupsForUser } from '@/lib/data/queries';
import { AdminGroupsMessenger } from '@/components/admin/AdminGroupsMessenger';

export const dynamic = 'force-dynamic';

export default async function AdminGroupsPage() {
  const ctx = await requirePageUser(['admin']);
  const groups = await listGroupsForUser({
    userId: ctx.userId,
    role: 'admin',
    includeArchived: true,
  });

  return <AdminGroupsMessenger initialGroups={groups} />;
}
