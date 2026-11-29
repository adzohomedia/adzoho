import { requirePageUser } from '@/lib/data/auth';
import { listIssuesForUser } from '@/lib/data/queries';
import { IssuesQueueClient } from '@/components/issues/IssuesQueueClient';

export const dynamic = 'force-dynamic';

export default async function AdminIssuesPage() {
  const ctx = await requirePageUser(['admin']);
  const issues = await listIssuesForUser({
    userId: ctx.userId,
    role: 'admin',
  });

  return (
    <IssuesQueueClient
      issues={issues}
      viewerId={ctx.userId}
      baseGroupPath="/admin/groups"
      heading="All project issues"
      subtitle="Cross-group issue queue across active client workspaces."
    />
  );
}
