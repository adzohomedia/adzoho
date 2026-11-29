import Link from 'next/link';
import {
  MessageSquare,
  CircleAlert,
  Clock,
  Users,
  ArrowUpRight,
} from 'lucide-react';
import { requirePageUser } from '@/lib/data/auth';
import {
  listGroupsForUser,
  listAdminMembers,
  listAdminInvites,
} from '@/lib/data/queries';
import { TimeAgo } from '@/components/ui/TimeAgo';

export const dynamic = 'force-dynamic';

export default async function AdminOverviewPage() {
  const ctx = await requirePageUser(['admin']);
  const [groups, members, invites] = await Promise.all([
    listGroupsForUser({
      userId: ctx.userId,
      role: 'admin',
      includeArchived: true,
    }),
    listAdminMembers(),
    listAdminInvites(),
  ]);

  const activeGroups = groups.filter((g) => !g.archived);
  const slaBreaches = activeGroups.filter((g) => g.slaBreached);
  const openIssues = activeGroups.reduce((acc, g) => acc + g.openTicketsCount, 0);
  const activeMembers = members.filter(
    (m) => m.status === 'active' && m.role !== 'admin'
  ).length;
  const pendingInvites = invites.filter(
    (inv) => !inv.usedAt && !inv.revokedAt && !inv.isExpired
  ).length;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#141923]">Workspace overview</h1>
          <p className="text-sm text-[#4b5059] mt-1">
            Project groups, masked directory, and open issues
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/admin/invites"
            className="inline-flex items-center min-h-10 px-4 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] transition-colors"
          >
            Create invite link
          </Link>
          <Link
            href="/admin/groups"
            className="inline-flex items-center min-h-10 px-4 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-sm font-medium text-[#141923] hover:bg-[#f7f7f5] transition-colors"
          >
            Open messenger
          </Link>
        </div>
      </header>

      {/* Architectural Metric Strip */}
      <section
        aria-label="Workspace metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-[#e5e5e3] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[#e5e5e3] bg-[#ffffff]"
      >
        <Link
          href="/admin/groups"
          className="group p-4 hover:bg-[#f9f9f8] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#4b5059]">
            <span>Active groups</span>
            <MessageSquare className="w-4 h-4 text-[#8a6216]" aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold text-[#141923] mt-2 tabular-nums">
            {activeGroups.length}
          </div>
          <div className="text-xs text-[#646870] mt-1 flex items-center gap-1 group-hover:text-[#8a6216]">
            <span>View chat rooms</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        </Link>

        <Link
          href="/admin/issues"
          className="group p-4 hover:bg-[#f9f9f8] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#4b5059]">
            <span>Open issues</span>
            <CircleAlert className="w-4 h-4 text-[#646870]" aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold text-[#141923] mt-2 tabular-nums">
            {openIssues}
          </div>
          <div className="text-xs text-[#646870] mt-1 flex items-center gap-1 group-hover:text-[#8a6216]">
            <span>Open issue queue</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
        </Link>

        <div
          className={`p-4 ${slaBreaches.length > 0 ? 'bg-[#fef2f2]' : ''}`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#4b5059]">
            <span>SLA attention</span>
            <Clock
              className={`w-4 h-4 ${
                slaBreaches.length > 0 ? 'text-[#b91c1c]' : 'text-[#15803d]'
              }`}
              aria-hidden="true"
            />
          </div>
          <div
            className={`text-2xl font-semibold mt-2 tabular-nums ${
              slaBreaches.length > 0 ? 'text-[#b91c1c]' : 'text-[#141923]'
            }`}
          >
            {slaBreaches.length}
          </div>
          <div
            className={`text-xs mt-1 ${
              slaBreaches.length > 0 ? 'text-[#b91c1c]' : 'text-[#15803d]'
            }`}
          >
            {slaBreaches.length > 0 ? 'Reply target overdue' : 'All channels within SLA'}
          </div>
        </div>

        <Link
          href="/admin/members"
          className="group p-4 hover:bg-[#f9f9f8] transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#4b5059]">
            <span>Active members</span>
            <Users className="w-4 h-4 text-[#15803d]" aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold text-[#141923] mt-2 tabular-nums">
            {activeMembers}
          </div>
          <div className="text-xs text-[#646870] mt-1 group-hover:text-[#8a6216]">
            {pendingInvites > 0
              ? `${pendingInvites} pending ${pendingInvites === 1 ? 'invite' : 'invites'}`
              : 'Masked directory'}
          </div>
        </Link>
      </section>

      {slaBreaches.length > 0 && (
        <section
          aria-labelledby="sla-heading"
          className="rounded-md border border-[#fecaca] bg-[#fef2f2] p-4 space-y-3"
        >
          <h2 id="sla-heading" className="text-sm font-semibold text-[#b91c1c]">
            Client threads past SLA target
          </h2>
          <ul className="divide-y divide-[#fecaca]">
            {slaBreaches.map((g) => (
              <li
                key={g.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <Link
                    href={`/admin/groups/${g.id}`}
                    className="font-medium text-[#141923] underline hover:text-[#8a6216]"
                  >
                    {g.name}
                  </Link>
                  <span className="text-xs text-[#4b5059] ml-3">
                    Target {g.slaHours}h
                  </span>
                </div>
                {g.awaitingReplySince && (
                  <div className="text-xs font-medium text-[#b91c1c]">
                    Waiting since <TimeAgo date={g.awaitingReplySince} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="groups-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="groups-heading" className="text-base font-semibold text-[#141923]">
            Recent groups
          </h2>
          <Link
            href="/admin/groups"
            className="text-sm text-[#8a6216] font-medium hover:underline"
          >
            View all in messenger
          </Link>
        </div>

        {groups.length === 0 ? (
          <div className="py-12 text-center border border-[#e5e5e3] rounded-md space-y-1.5">
            <p className="text-sm font-medium text-[#141923]">No groups created yet</p>
            <p className="text-xs text-[#646870]">
              Create a project group in the messenger, then invite clients and team members.
            </p>
          </div>
        ) : (
          <div
            className="table-region rounded-md border border-[#e5e5e3] bg-[#ffffff]"
            tabIndex={0}
            role="region"
            aria-labelledby="groups-heading"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Group</th>
                  <th scope="col">Members</th>
                  <th scope="col">Open issues</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last activity</th>
                </tr>
              </thead>
              <tbody>
                {groups.slice(0, 10).map((g) => (
                  <tr key={g.id}>
                    <th scope="row">
                      <Link
                        href={`/admin/groups/${g.id}`}
                        className="text-[#141923] font-medium underline hover:text-[#8a6216]"
                      >
                        {g.name}
                      </Link>
                      <div className="text-xs text-[#646870] mono font-normal mt-0.5">
                        {g.projectCode}
                      </div>
                    </th>
                    <td data-label="Members" className="tabular-nums">{g.memberCount}</td>
                    <td data-label="Open issues" className="tabular-nums">
                      {g.openTicketsCount}
                    </td>
                    <td data-label="Status">
                      {g.archived ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#646870]">
                          <span className="w-1.5 h-1.5 rounded-sm bg-[#646870]" aria-hidden="true" />
                          <span>Archived</span>
                        </span>
                      ) : g.slaBreached ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b91c1c]">
                          <span className="w-1.5 h-1.5 rounded-sm bg-[#b91c1c]" aria-hidden="true" />
                          <span>SLA overdue</span>
                        </span>
                      ) : g.awaitingReplySince ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#92400e]">
                          <span className="w-1.5 h-1.5 rounded-sm bg-[#92400e]" aria-hidden="true" />
                          <span>Awaiting reply</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803d]">
                          <span className="w-1.5 h-1.5 rounded-sm bg-[#15803d]" aria-hidden="true" />
                          <span>Active</span>
                        </span>
                      )}
                    </td>
                    <td data-label="Last activity" className="whitespace-nowrap">
                      <TimeAgo date={g.lastActivityAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
