import { requirePageUser } from '@/lib/data/auth';
import { listIssuesForUser } from '@/lib/data/queries';
import { IssuesQueueClient } from '@/components/issues/IssuesQueueClient';

export const dynamic = 'force-dynamic';

export default async function EmployeeIssuesPage() {
  const ctx = await requirePageUser(['employee', 'admin']);
  const issues = await listIssuesForUser({
    userId: ctx.userId,
    role: ctx.profile.role,
  });

  return (
    <IssuesQueueClient
      issues={issues}
      viewerId={ctx.userId}
      baseGroupPath="/app/groups"
      heading="Issues queue"
      subtitle="Open and assigned issues across your project groups. Client emails stay hidden."
    />
  );
}
