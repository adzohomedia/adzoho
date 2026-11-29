'use client';

import { useState, useCallback, useId } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { NativeDialog } from '@/components/ui/NativeDialog';
import { MessengerLayout } from '@/components/messaging/MessengerLayout';
import type { GroupSummaryDTO } from '@/lib/data/types';

interface AdminGroupsMessengerProps {
  initialGroups: GroupSummaryDTO[];
  activeGroupId?: string;
  children?: React.ReactNode;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
}

export function AdminGroupsMessenger({
  initialGroups,
  activeGroupId,
  children,
}: AdminGroupsMessengerProps) {
  const router = useRouter();
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [description, setDescription] = useState('');
  const [slaHours, setSlaHours] = useState(24);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // Delete confirm dialog
  const [deleteTarget, setDeleteTarget] = useState<GroupSummaryDTO | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const nameInputId = useId();
  const codeInputId = useId();
  const descInputId = useId();
  const slaInputId = useId();
  const deleteConfirmId = useId();

  const deletedIdSet = new Set(deletedIds);
  const activeList = initialGroups.filter((g) => !deletedIdSet.has(g.id));
  const visibleGroups = activeList.filter((g) => showArchived || !g.archived);

  function handleNameChange(val: string) {
    setName(val);
    if (!projectCode || projectCode === slugify(name)) {
      setProjectCode(slugify(val));
    }
  }

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      const res = await fetch('/api/admin/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          projectCode,
          description,
          slaHours: Number(slaHours),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error ?? 'Could not create group.');
        return;
      }
      setCreateOpen(false);
      setName('');
      setProjectCode('');
      setDescription('');
      setSlaHours(24);
      router.push(`/admin/groups/${data.group.id}`);
      router.refresh();
    } catch {
      setCreateError('Network error while creating group.');
    } finally {
      setCreating(false);
    }
  }

  const handleDeleteClick = useCallback((g: GroupSummaryDTO) => {
    setDeleteTarget(g);
    setDeleteConfirmName('');
    setDeleteError('');
  }, []);

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    if (deleteConfirmName.trim() !== deleteTarget.name) {
      setDeleteError('Group name does not match. Type the exact name to confirm.');
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      const res = await fetch(`/api/admin/groups/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.error ?? 'Could not delete group.');
        return;
      }
      const deletedId = deleteTarget.id;
      setDeletedIds((prev) => (prev.includes(deletedId) ? prev : [...prev, deletedId]));
      setDeleteTarget(null);
      if (activeGroupId === deletedId) {
        router.push('/admin/groups');
      }
      router.refresh();
    } catch {
      setDeleteError('Network error while deleting group.');
    } finally {
      setDeleting(false);
    }
  }

  const hasArchived = activeList.some((g) => g.archived);

  const sidebarActions = (
    <button
      type="button"
      onClick={() => setCreateOpen(true)}
      className="inline-flex items-center gap-1 min-h-8 px-2.5 rounded-md bg-[#141923] text-[#ffffff] text-xs font-medium hover:bg-[#232a38] transition-colors"
    >
      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
      <span>New group</span>
    </button>
  );

  const sidebarSubbar = hasArchived ? (
    <label className="inline-flex items-center gap-2 text-xs text-[#4b5059] cursor-pointer px-0.5">
      <input
        type="checkbox"
        checked={showArchived}
        onChange={(e) => setShowArchived(e.target.checked)}
        className="w-3.5 h-3.5 accent-[#141923]"
      />
      <span>Show archived groups</span>
    </label>
  ) : null;

  return (
    <>
      <MessengerLayout
        groups={visibleGroups}
        basePath="/admin/groups"
        activeGroupId={activeGroupId}
        sidebarActions={sidebarActions}
        sidebarSubbar={sidebarSubbar}
        onDeleteGroup={handleDeleteClick}
        emptyMessage="No groups created yet. Click New group to start a project workspace."
      >
        {children ?? <></>}
      </MessengerLayout>

      {/* Create group dialog */}
      <NativeDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create project group"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label
              htmlFor={nameInputId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Group name
            </label>
            <input
              id={nameInputId}
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Project Atlas — Mobile App"
              autoFocus
            />
          </div>
          <div>
            <label
              htmlFor={codeInputId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Project code
            </label>
            <p className="text-xs text-[#646870] mb-1">
              Lowercase letters, numbers, and hyphens only.
            </p>
            <input
              id={codeInputId}
              type="text"
              required
              pattern="[a-z0-9][a-z0-9\-]{1,30}"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={projectCode}
              onChange={(e) => setProjectCode(e.target.value.toLowerCase())}
              placeholder="project-atlas"
            />
          </div>
          <div>
            <label
              htmlFor={descInputId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Scope summary (optional)
            </label>
            <textarea
              id={descInputId}
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="iOS & API support channel"
            />
          </div>
          <div>
            <label
              htmlFor={slaInputId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Response SLA target (hours)
            </label>
            <input
              id={slaInputId}
              type="number"
              min={1}
              max={720}
              required
              value={slaHours}
              onChange={(e) => setSlaHours(Number(e.target.value))}
            />
          </div>
          {createError && (
            <p className="text-sm text-[#b91c1c]" role="alert">
              {createError}
            </p>
          )}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923] hover:bg-[#f7f7f5]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="min-h-10 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60"
            >
              {creating ? 'Creating...' : 'Create group'}
            </button>
          </div>
        </form>
      </NativeDialog>

      {/* Delete confirm dialog */}
      <NativeDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete group permanently"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#4b5059]">
              This permanently deletes{' '}
              <strong className="text-[#141923]">{deleteTarget.name}</strong> along
              with all messages, issues, and uploaded photos or videos. This
              cannot be undone.
            </p>
            <div>
              <label
                htmlFor={deleteConfirmId}
                className="block text-sm font-medium text-[#141923] mb-1"
              >
                Type the group name to confirm
              </label>
              <input
                id={deleteConfirmId}
                type="text"
                value={deleteConfirmName}
                onChange={(e) => {
                  setDeleteConfirmName(e.target.value);
                  if (deleteError) setDeleteError('');
                }}
                placeholder={deleteTarget.name}
                autoFocus
                autoComplete="off"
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
                onClick={() => setDeleteTarget(null)}
                className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923] hover:bg-[#f7f7f5]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteConfirm()}
                disabled={deleting || deleteConfirmName.trim() !== deleteTarget.name}
                className="min-h-10 px-5 rounded-md bg-[#b91c1c] text-[#ffffff] text-sm font-medium hover:bg-[#991b1b] disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete permanently'}
              </button>
            </div>
          </div>
        )}
      </NativeDialog>
    </>
  );
}
