import { notFound } from 'next/navigation';
import { requirePageUser, verifyGroupAccess } from '@/lib/data/auth';
import { getGroupWorkspaceData, listGroupsForUser } from '@/lib/data/queries';
import { GroupWorkspaceClient } from '@/components/messaging/GroupWorkspaceClient';
import { MessengerLayout } from '@/components/messaging/MessengerLayout';

export const dynamic = 'force-dynamic';

export default async function EmployeeGroupDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ticket?: string }>;
}) {
  const ctx = await requirePageUser(['employee', 'admin']);
  const { id } = await params;
  const { ticket } = await searchParams;

  const [access, groups] = await Promise.all([
    verifyGroupAccess({ userId: ctx.userId, role: ctx.profile.role, groupId: id }),
    listGroupsForUser({ userId: ctx.userId, role: ctx.profile.role, includeArchived: false }),
  ]);

  if (!access.allowed) {
    notFound();
  }

  const workspace = await getGroupWorkspaceData({
    groupId: id,
    viewerRole: ctx.profile.role,
    viewerId: ctx.userId,
  });

  if (!workspace.group) {
    notFound();
  }

  return (
    <MessengerLayout groups={groups} basePath="/app/groups" activeGroupId={id}>
      <GroupWorkspaceClient
        viewerId={ctx.userId}
        viewerRole={ctx.profile.role}
        initialGroup={workspace.group}
        initialMembers={workspace.members}
        initialTickets={workspace.tickets}
        initialMessages={workspace.messages}
        initialReadReceipts={[]}
        initialTicketId={ticket}
      />
    </MessengerLayout>
  );
}
