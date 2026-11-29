import { requirePageUser } from '@/lib/data/auth';
import { listGroupsForUser } from '@/lib/data/queries';
import { MessengerLayout } from '@/components/messaging/MessengerLayout';

export const dynamic = 'force-dynamic';

export default async function EmployeeGroupsPage() {
  const ctx = await requirePageUser(['employee', 'admin']);
  const groups = await listGroupsForUser({
    userId: ctx.userId,
    role: ctx.profile.role,
    includeArchived: false,
  });

  return (
    <MessengerLayout
      groups={groups}
      basePath="/app/groups"
      emptyMessage="You have not been assigned to any active project groups yet. Contact your administrator."
    >
      <></>
    </MessengerLayout>
  );
}
