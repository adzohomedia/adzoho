'use client';

import { useState, useId } from 'react';
import { Download, Search } from 'lucide-react';
import { TimeAgo } from '@/components/ui/TimeAgo';
import { buildAuditLogCsv } from '@/lib/security/csv';
import type { AuditLogDTO } from '@/lib/data/types';

function actionTextColor(action: string): string {
  if (action.includes('deleted') || action.includes('redacted') || action.includes('revoked')) {
    return 'text-[#b91c1c]';
  }
  if (action.startsWith('auth.') || action.startsWith('password.')) {
    return 'text-[#92400e]';
  }
  if (action.startsWith('group.') || action.startsWith('invite.')) {
    return 'text-[#8a6216]';
  }
  return 'text-[#15803d]';
}

function formatMetadataSummary(metadata: Record<string, unknown>): string {
  const entries = Object.entries(metadata);
  if (entries.length === 0) return '—';
  return entries
    .map(([key, val]) => {
      const readableKey = key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
      const displayVal =
        typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean'
          ? String(val)
          : JSON.stringify(val);
      return `${readableKey}: ${displayVal}`;
    })
    .join(' · ');
}

export function AdminAuditClient({
  initialLogs,
}: {
  initialLogs: AuditLogDTO[];
}) {
  const [query, setQuery] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  const searchId = useId();
  const actionSelectId = useId();

  const distinctActions = Array.from(
    new Set(initialLogs.map((l) => l.action))
  ).sort();

  const filtered = initialLogs.filter((entry) => {
    if (actionFilter !== 'all' && entry.action !== actionFilter) {
      return false;
    }
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.actorDisplayName.toLowerCase().includes(q) ||
      entry.action.toLowerCase().includes(q) ||
      entry.targetType.toLowerCase().includes(q) ||
      JSON.stringify(entry.metadata).toLowerCase().includes(q)
    );
  });

  function handleExportCsv() {
    const csv = buildAuditLogCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `adzoho-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#141923]">Audit log</h1>
          <p className="text-sm text-[#4b5059] mt-1">
            Append-only record of workspace onboarding, membership, media, and chat events.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <search>
            <form
              onSubmit={(e) => e.preventDefault()}
              className="flex flex-wrap items-center gap-2.5"
            >
              <div>
                <label htmlFor={actionSelectId} className="visually-hidden">
                  Filter by action
                </label>
                <select
                  id={actionSelectId}
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  className="compact-input w-auto min-w-44"
                >
                  <option value="all">All actions</option>
                  {distinctActions.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative">
                <label htmlFor={searchId} className="visually-hidden">
                  Search audit log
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
                  placeholder="Search actor or metadata..."
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="compact-input pl-9 w-56 sm:w-64"
                />
              </div>
            </form>
          </search>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 min-h-10 px-4 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-sm font-medium text-[#141923] hover:bg-[#f7f7f5] disabled:opacity-50 transition-colors"
          >
            <Download className="w-4 h-4 text-[#8a6216]" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
      </header>

      {filtered.length === 0 ? (
        <div className="rounded-md border border-[#e5e5e3] bg-[#f9f9f8] p-8 text-center text-sm text-[#4b5059]">
          No audit events match your filter.
        </div>
      ) : (
        <div
          className="table-region rounded-md border border-[#e5e5e3] bg-[#ffffff]"
          tabIndex={0}
          role="region"
          aria-label="Audit log"
        >
          <table className="data-table">
            <caption className="visually-hidden">Immutable workspace audit log</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Actor</th>
                <th scope="col">Action</th>
                <th scope="col">Target</th>
                <th scope="col">Metadata</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => (
                <tr key={entry.id}>
                  <td data-label="When" className="whitespace-nowrap">
                    <TimeAgo date={entry.createdAt} />
                  </td>
                  <th scope="row" className="whitespace-nowrap">
                    <span>{entry.actorDisplayName}</span>
                    {entry.actorRole && (
                      <span className="text-xs text-[#646870] font-normal ml-1.5">
                        ({entry.actorRole})
                      </span>
                    )}
                  </th>
                  <td data-label="Action" className="whitespace-nowrap">
                    <span
                      className={`mono text-xs font-medium ${actionTextColor(entry.action)}`}
                    >
                      {entry.action}
                    </span>
                  </td>
                  <td data-label="Target" className="text-sm text-[#4b5059] whitespace-nowrap">
                    {entry.targetType}
                  </td>
                  <td
                    data-label="Metadata"
                    className="mono text-xs text-[#4b5059] max-w-[16rem] [overflow-wrap:anywhere] leading-5"
                  >
                    {formatMetadataSummary(entry.metadata)}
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
