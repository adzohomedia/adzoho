import { requirePageUser } from '@/lib/data/auth';
import { listAdminMembers } from '@/lib/data/queries';
import { AdminMembersClient } from '@/components/admin/AdminMembersClient';

export const dynamic = 'force-dynamic';

export default async function AdminMembersPage() {
  await requirePageUser(['admin']);
  const members = await listAdminMembers();

  return <AdminMembersClient initialMembers={members} />;
}
