import { requirePageUser } from '@/lib/data/auth';
import { listGroupsForUser } from '@/lib/data/queries';
import { MessengerLayout } from '@/components/messaging/MessengerLayout';

export const dynamic = 'force-dynamic';

export default async function ClientPortalPage() {
  const ctx = await requirePageUser(['client', 'admin']);
  const groups = await listGroupsForUser({
    userId: ctx.userId,
    role: ctx.profile.role,
    includeArchived: false,
  });

  return (
    <MessengerLayout
      groups={groups}
      basePath="/portal/groups"
      emptyMessage="You have not been added to any active project groups yet. Ask your agency admin to assign you."
    >
      <></>
    </MessengerLayout>
  );
}
