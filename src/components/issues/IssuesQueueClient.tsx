'use client';

import { useState, useId } from 'react';
import Link from 'next/link';
import { Search, CircleDot } from 'lucide-react';
import { IssuePriorityGlyph, IssueStatusGlyph } from '@/components/issues/IssueGlyphs';
import { TimeAgo } from '@/components/ui/TimeAgo';
import type { CrossGroupTicketDTO, TicketStatus } from '@/lib/data/types';

const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_client: 'Waiting on client',
  resolved: 'Resolved',
};

export function IssuesQueueClient({
  issues,
  viewerId,
  baseGroupPath,
  heading,
  subtitle,
}: {
  issues: CrossGroupTicketDTO[];
  viewerId: string;
  baseGroupPath: '/admin/groups' | '/app/groups';
  heading: string;
  subtitle: string;
}) {
  const [filter, setFilter] = useState<
    'active' | 'assigned_me' | 'urgent' | 'waiting_client' | 'resolved' | 'all'
  >('active');
  const [query, setQuery] = useState('');

  const filterSelectId = useId();
  const searchId = useId();

  const filtered = issues.filter((issue) => {
    if (filter === 'active' && issue.status === 'resolved') return false;
    if (
      filter === 'assigned_me' &&
      (issue.assignedToId !== viewerId || issue.status === 'resolved')
    ) {
      return false;
    }
    if (
      filter === 'urgent' &&
      (issue.priority !== 'urgent' || issue.status === 'resolved')
    ) {
      return false;
    }
    if (filter === 'waiting_client' && issue.status !== 'waiting_client') {
      return false;
    }
    if (filter === 'resolved' && issue.status !== 'resolved') return false;

    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      issue.title.toLowerCase().includes(q) ||
      issue.groupName.toLowerCase().includes(q) ||
      issue.projectCode.toLowerCase().includes(q) ||
      issue.raisedByName.toLowerCase().includes(q) ||
      issue.id.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#141923]">{heading}</h1>
          <p className="text-sm text-[#4b5059] mt-1">{subtitle}</p>
        </div>

        <search>
          <form
            onSubmit={(e) => e.preventDefault()}
            className="flex flex-wrap items-center gap-2.5"
          >
            <div>
              <label htmlFor={filterSelectId} className="visually-hidden">
                Issue filter
              </label>
              <select
                id={filterSelectId}
                value={filter}
                onChange={(e) => setFilter(e.target.value as typeof filter)}
                className="compact-input w-auto min-w-44"
              >
                <option value="active">All open issues</option>
                <option value="assigned_me">Assigned to me</option>
                <option value="urgent">Urgent only</option>
                <option value="waiting_client">Waiting on client</option>
                <option value="resolved">Resolved</option>
                <option value="all">Everything</option>
              </select>
            </div>
            <div className="relative">
              <label htmlFor={searchId} className="visually-hidden">
                Search issues
              </label>
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#646870] pointer-events-none"
                aria-hidden="true"
              />
              <input
                id={searchId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by title or project..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="compact-input pl-9 w-56"
              />
            </div>
          </form>
        </search>
      </header>

      {filtered.length === 0 ? (
        <div className="rounded-md border border-[#e5e5e3] bg-[#f9f9f8] p-10 text-center space-y-2">
          <div className="flex justify-center text-[#646870]">
            <CircleDot className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-[#141923]">
            No issues match this filter right now
          </p>
          <p className="text-xs text-[#646870] max-w-sm mx-auto">
            Issues created inside any project chat room appear here automatically.
          </p>
        </div>
      ) : (
        <div
          className="table-region rounded-md border border-[#e5e5e3] bg-[#ffffff]"
          tabIndex={0}
          role="region"
          aria-label="Issues queue"
        >
          <table className="data-table">
            <caption className="visually-hidden">
              Issues across accessible project groups
            </caption>
            <thead>
              <tr>
                <th scope="col">Issue</th>
                <th scope="col">Project</th>
                <th scope="col">Status</th>
                <th scope="col">Priority</th>
                <th scope="col">Assignee</th>
                <th scope="col">Raised by</th>
                <th scope="col">Updated</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((issue) => (
                <tr key={issue.id}>
                  <th scope="row">
                    <div className="flex items-start gap-2">
                      <span className="mt-1">
                        <IssueStatusGlyph status={issue.status} />
                      </span>
                      <div>
                        <Link
                          href={`${baseGroupPath}/${issue.groupId}?ticket=${issue.id}`}
                          className="text-[#141923] font-medium hover:underline hover:text-[#8a6216]"
                        >
                          {issue.title}
                        </Link>
                        <div className="mono text-[11px] text-[#646870] mt-0.5">
                          #{issue.id.slice(0, 6)}
                        </div>
                      </div>
                    </div>
                  </th>
                  <td data-label="Project">
                    <div className="text-[#141923]">{issue.groupName}</div>
                    <div className="text-xs text-[#646870] mono">
                      {issue.projectCode}
                    </div>
                  </td>
                  <td data-label="Status" className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4b5059]">
                      <IssueStatusGlyph status={issue.status} />
                      <span>{STATUS_LABEL[issue.status]}</span>
                    </span>
                  </td>
                  <td data-label="Priority" className="whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        issue.priority === 'urgent' ? 'text-[#b91c1c]' : 'text-[#4b5059]'
                      }`}
                    >
                      <IssuePriorityGlyph priority={issue.priority} />
                      <span>{issue.priority === 'urgent' ? 'Urgent' : 'Normal'}</span>
                    </span>
                  </td>
                  <td data-label="Assignee">
                    {issue.assignedToName ?? (
                      <span className="text-[#646870]">Unassigned</span>
                    )}
                  </td>
                  <td data-label="Raised by">{issue.raisedByName}</td>
                  <td data-label="Updated" className="whitespace-nowrap">
                    <TimeAgo date={issue.updatedAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
