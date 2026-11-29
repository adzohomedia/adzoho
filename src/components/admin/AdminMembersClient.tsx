'use client';

import { useState, useId } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Copy, Check, Search } from 'lucide-react';
import { NativeDialog } from '@/components/ui/NativeDialog';
import { TimeAgo } from '@/components/ui/TimeAgo';
import type { AdminMemberDTO } from '@/lib/data/types';

export function AdminMembersClient({
  initialMembers,
}: {
  initialMembers: AdminMemberDTO[];
}) {
  const router = useRouter();
  const [members, setMembers] = useState<AdminMemberDTO[]>(initialMembers);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<AdminMemberDTO | null>(null);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [confirmSuspend, setConfirmSuspend] = useState<AdminMemberDTO | null>(null);
  const [resetResult, setResetResult] = useState<{
    memberName: string;
    url: string;
  } | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  const searchId = useId();
  const renameInputId = useId();

  const filtered = members.filter((m) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      m.displayName.toLowerCase().includes(q) ||
      m.realEmail.toLowerCase().includes(q) ||
      m.role.toLowerCase().includes(q)
    );
  });

  function openRename(member: AdminMemberDTO) {
    setEditing(member);
    setNewName(member.displayName);
    setError('');
  }

  async function handleSaveRename(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError('');

    try {
      const res = await fetch(`/api/admin/members/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: newName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not rename member.');
        return;
      }

      setMembers((prev) =>
        prev.map((m) =>
          m.id === editing.id ? { ...m, displayName: newName.trim() } : m
        )
      );
      setEditing(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(member: AdminMemberDTO) {
    const nextStatus = member.status === 'active' ? 'suspended' : 'active';
    setBusyMemberId(member.id);
    try {
      const res = await fetch(`/api/admin/members/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        setMembers((prev) =>
          prev.map((m) => (m.id === member.id ? { ...m, status: nextStatus } : m))
        );
        setConfirmSuspend(null);
        router.refresh();
      }
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleGenerateResetLink(member: AdminMemberDTO) {
    setBusyMemberId(member.id);
    setCopiedReset(false);
    try {
      const res = await fetch(`/api/admin/members/${member.id}/reset-link`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.resetUrl) {
        setResetResult({
          memberName: member.displayName,
          url: data.resetUrl as string,
        });
      }
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleCopyResetUrl() {
    if (!resetResult) return;
    await navigator.clipboard.writeText(resetResult.url);
    setCopiedReset(true);
    setTimeout(() => setCopiedReset(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#141923]">Members directory</h1>
          <p className="text-sm text-[#4b5059] mt-1">
            Real emails are visible only to you. Clients and employees see display names.
          </p>
        </div>

        <search>
          <form onSubmit={(e) => e.preventDefault()} className="relative w-full sm:w-72">
            <label htmlFor={searchId} className="visually-hidden">
              Search members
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
              placeholder="Filter by name or email..."
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="compact-input pl-9"
            />
          </form>
        </search>
      </div>

      <div
        className="table-region rounded-md border border-[#e5e5e3] bg-[#ffffff]"
        tabIndex={0}
        role="region"
        aria-label="Members"
      >
        <table className="data-table">
          <caption className="visually-hidden">
            All agency members with private email addresses
          </caption>
          <thead>
            <tr>
              <th scope="col">Display name</th>
              <th scope="col">Real email (admin only)</th>
              <th scope="col">Role</th>
              <th scope="col">Groups</th>
              <th scope="col">Status</th>
              <th scope="col">Joined</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((m) => (
              <tr key={m.id}>
                <th scope="row">{m.displayName}</th>
                <td data-label="Real email" className="mono text-xs text-[#4b5059]">
                  {m.realEmail}
                </td>
                <td data-label="Role">
                  <span className="text-xs font-medium text-[#4b5059]">
                    {m.role === 'admin'
                      ? 'Admin'
                      : m.role === 'employee'
                        ? 'Team'
                        : 'Client'}
                  </span>
                </td>
                <td data-label="Groups">
                  {m.groups.length === 0 ? (
                    <span className="text-[#646870]">None</span>
                  ) : (
                    <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs">
                      {m.groups.map((grp) => (
                        <Link
                          key={grp.id}
                          href={`/admin/groups/${grp.id}`}
                          className="text-[#141923] underline hover:text-[#8a6216] transition-colors"
                        >
                          {grp.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </td>
                <td data-label="Status">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                      m.status === 'suspended' ? 'text-[#b91c1c]' : 'text-[#15803d]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-sm ${
                        m.status === 'suspended' ? 'bg-[#b91c1c]' : 'bg-[#15803d]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{m.status === 'active' ? 'Active' : 'Suspended'}</span>
                  </span>
                </td>
                <td data-label="Joined" className="whitespace-nowrap">
                  <TimeAgo date={m.createdAt} />
                </td>
                <td data-label="Actions">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => openRename(m)}
                      className="px-2.5 py-1 rounded border border-[#d2d1cd] bg-[#ffffff] text-[#141923] hover:bg-[#f7f7f5]"
                    >
                      Rename
                    </button>
                    {m.role !== 'admin' && m.status === 'active' && (
                      <button
                        type="button"
                        disabled={busyMemberId === m.id}
                        onClick={() => void handleGenerateResetLink(m)}
                        className="px-2.5 py-1 rounded border border-[#d2d1cd] bg-[#ffffff] text-[#8a6216] hover:bg-[#fdf8eb]"
                      >
                        Reset link
                      </button>
                    )}
                    {m.role !== 'admin' && (
                      <button
                        type="button"
                        disabled={busyMemberId === m.id}
                        onClick={() =>
                          m.status === 'active'
                            ? setConfirmSuspend(m)
                            : void toggleStatus(m)
                        }
                        className={`px-2.5 py-1 rounded border ${
                          m.status === 'active'
                            ? 'border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] hover:bg-[#fee2e2]'
                            : 'border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]'
                        }`}
                      >
                        {m.status === 'active' ? 'Suspend' : 'Restore'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <NativeDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Change masked display name"
      >
        <form onSubmit={handleSaveRename} className="space-y-4">
          <p className="text-sm text-[#4b5059]">
            Updating this changes what everyone in assigned groups sees for{' '}
            <span className="mono">{editing?.realEmail}</span>.
          </p>
          <div>
            <label
              htmlFor={renameInputId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Display name
            </label>
            <input
              id={renameInputId}
              type="text"
              required
              maxLength={80}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
          </div>
          {error && (
            <p className="text-sm text-[#b91c1c]" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-10 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38]"
            >
              {saving ? 'Saving...' : 'Save name'}
            </button>
          </div>
        </form>
      </NativeDialog>

      <NativeDialog
        open={Boolean(confirmSuspend)}
        onClose={() => setConfirmSuspend(null)}
        title="Suspend member access"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#4b5059]">
            Suspending{' '}
            <strong className="font-medium text-[#141923]">
              {confirmSuspend?.displayName}
            </strong>{' '}
            immediately blocks their access to all project groups while keeping message
            history intact. You can restore them anytime.
          </p>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              autoFocus
              onClick={() => setConfirmSuspend(null)}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!confirmSuspend || busyMemberId === confirmSuspend.id}
              onClick={() => confirmSuspend && void toggleStatus(confirmSuspend)}
              className="min-h-10 px-5 rounded-md bg-[#b91c1c] text-[#ffffff] text-sm font-medium hover:bg-[#991b1b]"
            >
              Suspend access
            </button>
          </div>
        </div>
      </NativeDialog>

      <NativeDialog
        open={Boolean(resetResult)}
        onClose={() => setResetResult(null)}
        title="One-time password reset link"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#4b5059]">
            Send this 1-hour single-use link to{' '}
            <strong className="font-medium text-[#141923]">
              {resetResult?.memberName}
            </strong>
            . They will need to enter their own email address to confirm ownership.
          </p>
          <div className="p-3 bg-[#f9f9f8] border border-[#e5e5e3] rounded-md flex items-center gap-2">
            <code className="mono text-xs break-all flex-1 text-[#141923]">
              {resetResult?.url}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyResetUrl()}
              className="inline-flex items-center gap-1 min-h-9 px-3 rounded border border-[#d2d1cd] bg-[#ffffff] text-xs font-medium shrink-0 hover:bg-[#f7f7f5]"
            >
              {copiedReset ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#15803d]" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setResetResult(null)}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923]"
            >
              Done
            </button>
          </div>
        </div>
      </NativeDialog>
    </div>
  );
}
