import { notFound } from 'next/navigation';
import { requirePageUser } from '@/lib/data/auth';
import { getGroupWorkspaceData, listGroupsForUser, listAdminMembers } from '@/lib/data/queries';
import { GroupWorkspaceClient } from '@/components/messaging/GroupWorkspaceClient';
import { AdminGroupControls } from '@/components/admin/AdminGroupControls';
import { AdminGroupsMessenger } from '@/components/admin/AdminGroupsMessenger';

export const dynamic = 'force-dynamic';

export default async function AdminGroupDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ticket?: string }>;
}) {
  const ctx = await requirePageUser(['admin']);
  const { id } = await params;
  const { ticket } = await searchParams;

  const [workspace, allMembers, groups] = await Promise.all([
    getGroupWorkspaceData({ groupId: id, viewerRole: 'admin', viewerId: ctx.userId }),
    listAdminMembers({ includeGroups: false }),
    listGroupsForUser({ userId: ctx.userId, role: 'admin', includeArchived: true }),
  ]);

  if (!workspace.group) {
    notFound();
  }

  return (
    <AdminGroupsMessenger initialGroups={groups} activeGroupId={id}>
      <GroupWorkspaceClient
        viewerId={ctx.userId}
        viewerRole="admin"
        initialGroup={workspace.group}
        initialMembers={workspace.members}
        initialTickets={workspace.tickets}
        initialMessages={workspace.messages}
        initialReadReceipts={workspace.readReceipts}
        initialTicketId={ticket}
        adminActionsSlot={
          <AdminGroupControls
            groupId={workspace.group.id}
            groupName={workspace.group.name}
            archived={workspace.group.archived}
            slaHours={workspace.group.slaHours}
            relayAddress={workspace.group.relayAddress ?? null}
            currentMembers={workspace.members}
            allMembers={allMembers}
          />
        }
      />
    </AdminGroupsMessenger>
  );
}
