'use client';

import { useState, useId } from 'react';
import Link from 'next/link';
import { ArrowLeft, Search, Trash2 } from 'lucide-react';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';
import { TimeAgo } from '@/components/ui/TimeAgo';
import type { GroupSummaryDTO } from '@/lib/data/types';

interface MessengerLayoutProps {
  groups: GroupSummaryDTO[];
  basePath: '/portal/groups' | '/app/groups' | '/admin/groups';
  activeGroupId?: string;
  children: React.ReactNode;
  sidebarActions?: React.ReactNode;
  sidebarSubbar?: React.ReactNode;
  onDeleteGroup?: (group: GroupSummaryDTO) => void;
  emptyMessage?: string;
}

function GroupSidebarItem({
  group,
  href,
  active,
  onNavigate,
  onDelete,
}: {
  group: GroupSummaryDTO;
  href: string;
  active: boolean;
  onNavigate: () => void;
  onDelete?: (group: GroupSummaryDTO) => void;
}) {
  const initial = group.name.trim().charAt(0).toLocaleUpperCase() || 'G';
  const previewText = group.lastMessagePreview
    ? group.lastMessageSenderName
      ? `${group.lastMessageSenderName}: ${group.lastMessagePreview}`
      : group.lastMessagePreview
    : group.projectCode;

  return (
    <div className="relative group/item">
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        className={`flex items-start gap-3 px-3 py-2.5 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[#8a6216] ${
          active
            ? 'bg-[#f3f2ed] border-l-2 border-[#8a6216]'
            : 'border-l-2 border-transparent hover:bg-[#f7f7f5]'
        }`}
      >
        <span className="relative shrink-0 mt-0.5">
          <span
            aria-hidden="true"
            className={`w-9 h-9 rounded-sm text-sm font-semibold flex items-center justify-center select-none ${
              group.archived
                ? 'bg-[#646870] text-[#ffffff]'
                : active
                  ? 'bg-[#141923] text-[#ffffff]'
                  : 'bg-[#e9e8e3] text-[#141923]'
            }`}
          >
            {initial}
          </span>
          {!group.archived && (
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-sm bg-[#15803d] ring-2 ring-[#ffffff]"
            />
          )}
        </span>

        <div className={`flex-1 min-w-0 ${onDelete ? 'pr-7' : ''}`}>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-sm truncate leading-snug ${
                active || group.unreadCount > 0
                  ? 'font-semibold text-[#141923]'
                  : 'font-medium text-[#141923]'
              }`}
            >
              {group.name}
            </span>
            <span className="shrink-0 text-[11px] text-[#646870] tabular-nums">
              <TimeAgo date={group.lastActivityAt} short />
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 mt-0.5">
            <span className="text-xs text-[#4b5059] truncate">{previewText}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {group.slaBreached && (
                <span
                  className="text-[11px] text-[#b91c1c] font-medium"
                  title="SLA target overdue"
                >
                  Overdue
                </span>
              )}
              {group.unreadCount > 0 && (
                <span className="text-[11px] font-semibold tabular-nums bg-[#141923] text-[#ffffff] rounded-sm px-1.5 min-w-5 text-center leading-5">
                  {group.unreadCount > 99 ? '99+' : group.unreadCount}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-[#646870] mt-0.5">
            <span className="mono truncate">{group.projectCode}</span>
            {group.openTicketsCount > 0 && (
              <span className="text-[#92400e] font-medium shrink-0">
                · {group.openTicketsCount}{' '}
                {group.openTicketsCount === 1 ? 'issue' : 'issues'}
              </span>
            )}
            {group.archived && <span className="shrink-0">· Archived</span>}
          </div>
        </div>
      </Link>

      {onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete(group);
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 opacity-40 group-hover/item:opacity-100 focus-visible:opacity-100 p-1.5 rounded text-[#646870] hover:text-[#b91c1c] hover:bg-[#fef2f2] transition-opacity"
          title={`Delete ${group.name}`}
          aria-label={`Delete group ${group.name}`}
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function MessengerLayout({
  groups,
  basePath,
  activeGroupId,
  children,
  sidebarActions,
  sidebarSubbar,
  onDeleteGroup,
  emptyMessage,
}: MessengerLayoutProps) {
  const [query, setQuery] = useState('');
  const [pendingNav, setPendingNav] = useState<{
    targetId: string;
    fromActiveId: string | undefined;
  } | null>(null);
  const searchInputId = useId();

  const optimisticActiveId =
    pendingNav && pendingNav.fromActiveId === activeGroupId
      ? pendingNav.targetId
      : activeGroupId;

  const q = query.trim().toLowerCase();
  const filtered = q
    ? groups.filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          g.projectCode.toLowerCase().includes(q) ||
          (g.lastMessagePreview?.toLowerCase().includes(q) ?? false)
      )
    : groups;

  const backHref =
    basePath === '/portal/groups'
      ? '/portal'
      : basePath === '/app/groups'
        ? '/app'
        : '/admin/groups';

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden bg-[#ffffff]">
      {/* Group List Sidebar */}
      <aside
        aria-label="Project chats"
        data-mobile-hidden={activeGroupId ? 'true' : 'false'}
        className="messenger-sidebar border-r border-[#e5e5e3] bg-[#ffffff]"
      >
        <div className="shrink-0 px-3.5 pt-3.5 pb-3 border-b border-[#e5e5e3] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-semibold text-[#141923]">Groups</h1>
              <p className="text-xs text-[#646870]">
                {groups.length} {groups.length === 1 ? 'channel' : 'channels'}
              </p>
            </div>
            {sidebarActions}
          </div>

          <search>
            <form onSubmit={(e) => e.preventDefault()} className="relative">
              <label htmlFor={searchInputId} className="visually-hidden">
                Search groups
              </label>
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#646870] pointer-events-none"
                aria-hidden="true"
              />
              <input
                id={searchInputId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search groups..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="compact-input pl-9 bg-[#f7f7f5] border-transparent focus:bg-[#ffffff]"
              />
            </form>
          </search>

          {sidebarSubbar}
        </div>

        <nav
          aria-label="Your assigned project groups"
          className="flex-1 min-h-0 overflow-y-auto chat-scroll-pane p-1.5 space-y-0.5"
        >
          {filtered.length === 0 ? (
            <p className="text-xs text-[#4b5059] px-3 py-10 text-center leading-5">
              {q
                ? 'No groups match your search.'
                : emptyMessage ?? 'No active project groups are assigned yet.'}
            </p>
          ) : (
            filtered.map((g) => {
              const isSelected = g.id === optimisticActiveId;
              const displayGroup =
                isSelected && g.unreadCount > 0 ? { ...g, unreadCount: 0 } : g;
              return (
                <GroupSidebarItem
                  key={g.id}
                  group={displayGroup}
                  href={`${basePath}/${g.id}`}
                  active={isSelected}
                  onNavigate={() =>
                    setPendingNav({ targetId: g.id, fromActiveId: activeGroupId })
                  }
                  onDelete={onDeleteGroup}
                />
              );
            })
          )}
        </nav>
      </aside>

      {/* Active Conversation Pane */}
      <section
        aria-label="Conversation pane"
        data-mobile-hidden={activeGroupId ? 'false' : 'true'}
        className="messenger-pane bg-[#f9f9f8]"
      >
        {activeGroupId ? (
          <>
            <div className="messenger-mobile-back px-4 py-2 border-b border-[#e5e5e3] bg-[#ffffff]">
              <Link
                href={backHref}
                className="inline-flex items-center gap-1.5 min-h-9 text-sm font-medium text-[#141923] hover:underline"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>All groups</span>
              </Link>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {children}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="text-center max-w-sm space-y-3">
              <div className="flex justify-center">
                <AdzohoLogo height={38} />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#141923]">
                  Select a group to start messaging
                </p>
                <p className="text-xs text-[#4b5059] leading-5">
                  Choose a channel from the sidebar to read messages, share media, or
                  track issues.
                </p>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
