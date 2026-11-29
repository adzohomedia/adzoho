'use client';

import { useState, useId } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Trash2 } from 'lucide-react';
import { NativeDialog } from '@/components/ui/NativeDialog';
import type { AdminMemberDTO, PublicMemberDTO } from '@/lib/data/types';

interface AdminGroupControlsProps {
  groupId: string;
  groupName: string;
  archived: boolean;
  slaHours: number;
  relayAddress: string | null;
  currentMembers: PublicMemberDTO[];
  allMembers: AdminMemberDTO[];
}

export function AdminGroupControls({
  groupId,
  groupName,
  archived,
  slaHours,
  relayAddress,
  currentMembers,
  allMembers,
}: AdminGroupControlsProps) {
  const router = useRouter();
  const [selectedUserId, setSelectedUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [editingSla, setEditingSla] = useState(slaHours);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [confirmGroupName, setConfirmGroupName] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const memberSelectId = useId();
  const slaInputId = useId();
  const deleteInputId = useId();

  const currentMemberIds = new Set(currentMembers.map((m) => m.id));
  const availableToAdd = allMembers.filter(
    (m) =>
      m.role !== 'admin' &&
      m.status === 'active' &&
      !currentMemberIds.has(m.id)
  );

  async function handleAddMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedUserId) return;
    setBusy(true);
    setFeedback('');

    try {
      const res = await fetch(`/api/admin/groups/${groupId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selectedUserId }),
      });
      if (res.ok) {
        setSelectedUserId('');
        setFeedback('Member added to group.');
        router.refresh();
      } else {
        const data = await res.json();
        setFeedback(data.error ?? 'Could not add member.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(userId: string) {
    setBusy(true);
    setFeedback('');
    try {
      const res = await fetch(`/api/admin/groups/${groupId}/members`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (res.ok) {
        setFeedback('Member removed from group.');
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateSettings(updates: {
    slaHours?: number;
    archived?: boolean;
  }) {
    setBusy(true);
    setFeedback('');
    try {
      const res = await fetch(`/api/admin/groups/${groupId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        setFeedback('Group settings saved.');
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteGroup() {
    if (confirmGroupName.trim() !== groupName) {
      setDeleteError('Group name does not match.');
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      const res = await fetch(`/api/admin/groups/${groupId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.error ?? 'Could not delete group.');
        return;
      }
      setDeleteDialogOpen(false);
      router.push('/admin/groups');
      router.refresh();
    } catch {
      setDeleteError('Network error while deleting group.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="pt-6 border-t border-[#e5e5e3] text-sm space-y-5">
      <div className="font-semibold text-[#141923]">
        Group controls — assign members, SLA, archive, or delete
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onSubmit={handleAddMember} className="space-y-2">
          <label
            htmlFor={memberSelectId}
            className="block font-medium text-[#141923]"
          >
            Add existing client or employee
          </label>
          <div className="flex items-center gap-2">
            <select
              id={memberSelectId}
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              disabled={busy}
            >
              <option value="">Select member...</option>
              {availableToAdd.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.role} — {m.realEmail})
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!selectedUserId || busy}
              className="min-h-11 px-4 rounded-md bg-[#141923] text-[#ffffff] font-medium hover:bg-[#232a38] disabled:opacity-50 shrink-0"
            >
              Add
            </button>
          </div>
          <p className="text-xs text-[#4b5059] flex flex-wrap gap-3">
            <span>Onboard straight into this group:</span>
            <Link
              href={`/admin/invites?groupId=${groupId}&role=client`}
              className="underline text-[#8a6216]"
            >
              Invite client
            </Link>
            <Link
              href={`/admin/invites?groupId=${groupId}&role=employee`}
              className="underline text-[#8a6216]"
            >
              Invite employee
            </Link>
          </p>
        </form>

        <div className="space-y-2">
          <label htmlFor={slaInputId} className="block font-medium text-[#141923]">
            SLA target, archive, and deletion
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={slaInputId}
              type="number"
              min={1}
              max={720}
              value={editingSla}
              onChange={(e) => setEditingSla(Number(e.target.value))}
              className="w-24"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUpdateSettings({ slaHours: editingSla })}
              className="min-h-11 px-3 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-[#141923] hover:bg-[#f7f7f5]"
            >
              Save SLA
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUpdateSettings({ archived: !archived })}
              className="min-h-11 px-3 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-[#141923] hover:bg-[#f7f7f5]"
            >
              {archived ? 'Restore group' : 'Archive group'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmGroupName('');
                setDeleteError('');
                setDeleteDialogOpen(true);
              }}
              className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] hover:bg-[#fee2e2]"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Delete group</span>
            </button>
          </div>
          {relayAddress && (
            <p className="text-xs text-[#646870]">
              Reserved relay handle: <span className="mono">{relayAddress}</span>{' '}
              (activates when custom domain MX is added)
            </p>
          )}
        </div>
      </div>

      {currentMembers.length > 0 && (
        <div className="space-y-2">
          <div className="font-medium text-[#141923]">
            Current group roster (real emails visible only to admin)
          </div>
          <ul className="divide-y divide-[#e5e5e3]">
            {currentMembers.map((cm) => {
              const full = allMembers.find((am) => am.id === cm.id);
              return (
                <li
                  key={cm.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-medium text-[#141923]">
                      {cm.displayName}
                    </span>
                    <span className="text-[#646870] ml-2">({cm.role})</span>
                    {full && (
                      <span className="text-[#4b5059] ml-2 mono text-xs">
                        {full.realEmail}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemoveMember(cm.id)}
                    className="text-xs text-[#b91c1c] underline"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {feedback && (
        <p className="text-xs text-[#15803d]" role="status">
          {feedback}
        </p>
      )}

      <NativeDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title="Delete group permanently"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#4b5059]">
            Deleting <strong className="text-[#141923]">{groupName}</strong> permanently
            removes all messages, issues, memberships, and private photos/videos in this
            group. This action cannot be undone.
          </p>
          <div>
            <label
              htmlFor={deleteInputId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Type the exact group name to confirm
            </label>
            <input
              id={deleteInputId}
              type="text"
              value={confirmGroupName}
              onChange={(e) => {
                setConfirmGroupName(e.target.value);
                if (deleteError) setDeleteError('');
              }}
              placeholder={groupName}
              autoComplete="off"
              autoFocus
            />
          </div>
          {deleteError && (
            <p className="text-sm text-[#b91c1c]" role="alert">
              {deleteError}
            </p>
          )}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setDeleteDialogOpen(false)}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923] hover:bg-[#f7f7f5]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteGroup()}
              disabled={deleting || confirmGroupName.trim() !== groupName}
              className="min-h-10 px-5 rounded-md bg-[#b91c1c] text-[#ffffff] text-sm font-medium hover:bg-[#991b1b] disabled:opacity-50"
            >
              {deleting ? 'Deleting...' : 'Delete permanently'}
            </button>
          </div>
        </div>
      </NativeDialog>
    </div>
  );
}
