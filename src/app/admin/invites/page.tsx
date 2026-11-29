import { requirePageUser } from '@/lib/data/auth';
import { listAdminInvites, listGroupsForUser } from '@/lib/data/queries';
import { AdminInvitesClient } from '@/components/admin/AdminInvitesClient';

export const dynamic = 'force-dynamic';

export default async function AdminInvitesPage({
  searchParams,
}: {
  searchParams: Promise<{ groupId?: string; role?: string }>;
}) {
  const ctx = await requirePageUser(['admin']);
  const { groupId, role } = await searchParams;

  const [invites, groups] = await Promise.all([
    listAdminInvites(),
    listGroupsForUser({
      userId: ctx.userId,
      role: 'admin',
      includeArchived: false,
    }),
  ]);

  const safeRole = role === 'employee' ? 'employee' : 'client';

  return (
    <AdminInvitesClient
      initialInvites={invites}
      groups={groups}
      emailProviderConfigured={Boolean(process.env.RESEND_API_KEY)}
      defaultGroupId={groupId}
      defaultRole={safeRole}
    />
  );
}
