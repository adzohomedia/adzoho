'use client';

import { useState, useId } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Copy, Check, ShieldCheck, Link2, Lock } from 'lucide-react';
import { TimeAgo } from '@/components/ui/TimeAgo';
import type { AdminInviteDTO, GroupSummaryDTO } from '@/lib/data/types';

interface AdminInvitesClientProps {
  initialInvites: AdminInviteDTO[];
  groups: GroupSummaryDTO[];
  emailProviderConfigured: boolean;
  defaultGroupId?: string;
  defaultRole?: 'client' | 'employee';
}

export function AdminInvitesClient({
  initialInvites,
  groups,
  emailProviderConfigured,
  defaultGroupId,
  defaultRole = 'client',
}: AdminInvitesClientProps) {
  const router = useRouter();
  const [invites, setInvites] = useState<AdminInviteDTO[]>(initialInvites);

  const [role, setRole] = useState<'client' | 'employee'>(defaultRole);
  const [email, setEmail] = useState('');
  const [requireEmailMatch, setRequireEmailMatch] = useState(true);
  const [displayName, setDisplayName] = useState('');
  const [nameLocked, setNameLocked] = useState(true);
  const initialGroupSelection =
    defaultGroupId && groups.some((g) => g.id === defaultGroupId)
      ? defaultGroupId
      : groups[0]?.id ?? '';
  const [groupId, setGroupId] = useState(initialGroupSelection);
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [sendEmail, setSendEmail] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [generatedUrl, setGeneratedUrl] = useState('');
  const [emailNote, setEmailNote] = useState('');
  const [copied, setCopied] = useState(false);

  const emailId = useId();
  const nameId = useId();
  const groupSelectId = useId();
  const expiryId = useId();

  async function handleCreateInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setGeneratedUrl('');
    setEmailNote('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/admin/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          email: email.trim(),
          requireEmailMatch,
          displayName: displayName.trim(),
          nameLocked,
          groupId: groupId || '',
          expiresInDays: Number(expiresInDays),
          sendEmail: emailProviderConfigured && sendEmail,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not create invitation.');
        return;
      }

      setGeneratedUrl(data.inviteUrl as string);
      if (emailProviderConfigured && sendEmail) {
        setEmailNote(
          data.emailStatus?.sent
            ? 'Invitation email dispatched.'
            : `Email not sent (${data.emailStatus?.reason ?? 'provider inactive'}) — share the copied link directly.`
        );
      }

      setEmail('');
      setDisplayName('');
      const refreshRes = await fetch('/api/admin/invites', { cache: 'no-store' });
      if (refreshRes.ok) {
        const listData = await refreshRes.json();
        setInvites(listData.invites ?? []);
      }
      router.refresh();
    } catch {
      setError('Network error while generating invite.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!generatedUrl) return;
    await navigator.clipboard.writeText(generatedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleRevoke(id: string) {
    const res = await fetch(`/api/admin/invites/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setInvites((prev) =>
        prev.map((inv) =>
          inv.id === id ? { ...inv, revokedAt: new Date().toISOString() } : inv
        )
      );
    }
  }

  function inviteStatusLabel(inv: AdminInviteDTO): string {
    if (inv.revokedAt) return 'Revoked';
    if (inv.usedAt) return 'Accepted';
    if (inv.isExpired) return 'Expired';
    return 'Pending';
  }

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-[#141923]">Invitations</h1>
        <p className="text-sm text-[#4b5059] mt-1 max-w-[65ch]">
          Generate signed single-use onboarding links with fixed or editable display names.
        </p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-8 items-start pt-6 border-t border-[#e5e5e3]">
        <section
          aria-labelledby="new-invite-heading"
          className="space-y-5"
        >
          <h2 id="new-invite-heading" className="text-base font-semibold text-[#141923]">
            Create invite link
          </h2>

          <form onSubmit={handleCreateInvite} className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[#141923]">Role</legend>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-md border border-[#d2d1cd] text-sm font-medium text-[#4b5059] cursor-pointer has-[:checked]:border-[#8a6216] has-[:checked]:bg-[#fdf8eb] has-[:checked]:text-[#141923] transition-colors">
                  <input
                    type="radio"
                    name="role"
                    checked={role === 'client'}
                    onChange={() => setRole('client')}
                    className="visually-hidden"
                  />
                  <span>Client</span>
                </label>
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-md border border-[#d2d1cd] text-sm font-medium text-[#4b5059] cursor-pointer has-[:checked]:border-[#8a6216] has-[:checked]:bg-[#fdf8eb] has-[:checked]:text-[#141923] transition-colors">
                  <input
                    type="radio"
                    name="role"
                    checked={role === 'employee'}
                    onChange={() => setRole('employee')}
                    className="visually-hidden"
                  />
                  <span>Employee</span>
                </label>
              </div>
            </fieldset>

            <div>
              <label
                htmlFor={emailId}
                className="block text-sm font-medium text-[#141923] mb-1.5"
              >
                Real email address {requireEmailMatch ? '' : '(optional)'}
              </label>
              <input
                id={emailId}
                type="email"
                required={requireEmailMatch || (emailProviderConfigured && sendEmail)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="stakeholder@clientcompany.com"
              />
              <label className="inline-flex items-center gap-2 text-xs text-[#4b5059] mt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireEmailMatch}
                  onChange={(e) => setRequireEmailMatch(e.target.checked)}
                  className="w-4 h-4 accent-[#141923]"
                />
                <span>Require invitee to sign up with this exact email</span>
              </label>
            </div>

            <div>
              <label
                htmlFor={nameId}
                className="block text-sm font-medium text-[#141923] mb-1.5"
              >
                Masked display name
              </label>
              <input
                id={nameId}
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={
                  role === 'client' ? 'Atlas Product Lead' : 'Backend Engineer 01'
                }
              />
              <label className="inline-flex items-center gap-2 text-xs text-[#4b5059] mt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={nameLocked}
                  onChange={(e) => setNameLocked(e.target.checked)}
                  className="w-4 h-4 accent-[#141923]"
                />
                <span>Lock display name (user cannot change it)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor={groupSelectId}
                  className="block text-sm font-medium text-[#141923] mb-1.5"
                >
                  Assign to group
                </label>
                <select
                  id={groupSelectId}
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                >
                  <option value="">Assign later</option>
                  {groups
                    .filter((g) => !g.archived)
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={expiryId}
                  className="block text-sm font-medium text-[#141923] mb-1.5"
                >
                  Expires after (days)
                </label>
                <input
                  id={expiryId}
                  type="number"
                  min={1}
                  max={30}
                  required
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="rounded-md bg-[#f7f7f5] p-3 text-xs">
              <label
                className={`inline-flex items-center gap-2 ${
                  emailProviderConfigured
                    ? 'text-[#141923] cursor-pointer'
                    : 'text-[#646870] cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!emailProviderConfigured}
                  checked={emailProviderConfigured && sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                  className="w-4 h-4 accent-[#141923]"
                />
                <span>
                  Dispatch invite email automatically via Resend
                  {!emailProviderConfigured ? ' (not configured)' : ''}
                </span>
              </label>
              {!emailProviderConfigured && (
                <div className="mt-1 pl-6 text-[#646870]">
                  Share the generated link manually or check email status in{' '}
                  <Link href="/admin/settings" className="text-[#8a6216] underline">
                    Settings
                  </Link>
                </div>
              )}
            </div>

            {error && (
              <p className="text-sm text-[#b91c1c]" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Generating...' : 'Generate invite link'}
            </button>
          </form>

          {generatedUrl && (
            <div
              className="p-4 bg-[#fdf8eb] border border-[#e5d4aa] rounded-md space-y-2"
              role="status"
            >
              <div className="text-sm font-semibold text-[#141923]">
                Single-use invite link ready
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="mono text-xs break-all flex-1 text-[#141923]">
                  {generatedUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded border border-[#d2d1cd] bg-[#ffffff] text-xs font-medium text-[#141923] hover:bg-[#f7f7f5]"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#15803d]" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#8a6216]" aria-hidden="true" />
                      <span>Copy link</span>
                    </>
                  )}
                </button>
              </div>
              {emailNote && <p className="text-xs text-[#4b5059]">{emailNote}</p>}
            </div>
          )}
        </section>

        {/* Right Companion Summary */}
        <aside className="rounded-md bg-[#f7f7f5] p-5 space-y-4">
          <div className="text-sm font-semibold text-[#141923]">
            Invite behavior
          </div>
          <ul className="space-y-3 text-xs text-[#4b5059] leading-5">
            <li className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-[#8a6216] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Each link works once and expires after the selected window.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck
                className="w-4 h-4 text-[#15803d] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Email addresses remain visible only to you. Group chats show display
                names only.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Link2
                className="w-4 h-4 text-[#4b5059] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                If assigned to a group here, the recipient opens that room right away
                on joining.
              </span>
            </li>
          </ul>
        </aside>
      </div>

      <section aria-labelledby="invite-history-heading" className="space-y-3">
        <h2
          id="invite-history-heading"
          className="text-base font-semibold text-[#141923]"
        >
          Recent invitations
        </h2>

        {invites.length === 0 ? (
          <div className="rounded-md border border-[#e5e5e3] bg-[#f9f9f8] p-8 text-center text-sm text-[#4b5059]">
            No invitations issued yet. Generate a one-time link above to onboard a
            client or team member.
          </div>
        ) : (
          <div
            className="table-region rounded-md border border-[#e5e5e3] bg-[#ffffff]"
            tabIndex={0}
            role="region"
            aria-labelledby="invite-history-heading"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Display name</th>
                  <th scope="col">Role</th>
                  <th scope="col">Invited email</th>
                  <th scope="col">Group</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {invites.map((inv) => {
                  const status = inviteStatusLabel(inv);
                  return (
                    <tr key={inv.id}>
                      <th scope="row">
                        {inv.displayName}
                        <div className="text-xs text-[#646870] font-normal mt-0.5">
                          {inv.nameLocked ? 'Name locked' : 'Editable on join'}
                        </div>
                      </th>
                      <td data-label="Role">
                        <span className="text-xs font-medium text-[#4b5059]">
                          {inv.role === 'employee' ? 'Team' : 'Client'}
                        </span>
                      </td>
                      <td data-label="Invited email" className="mono text-xs text-[#4b5059]">
                        {inv.realEmail ?? 'Any email with link'}
                      </td>
                      <td data-label="Group">{inv.groupName ?? 'Unassigned'}</td>
                      <td data-label="Status">
                        <span
                          className={`text-xs font-medium ${
                            status === 'Revoked' || status === 'Expired'
                              ? 'text-[#646870]'
                              : status === 'Accepted'
                                ? 'text-[#15803d]'
                                : 'text-[#8a6216]'
                          }`}
                        >
                          {status}
                        </span>
                      </td>
                      <td data-label="Created" className="whitespace-nowrap">
                        <TimeAgo date={inv.createdAt} />
                      </td>
                      <td data-label="Action">
                        {status === 'Pending' ? (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(inv.id)}
                            className="px-2.5 py-1 rounded border border-[#fecaca] bg-[#fef2f2] text-xs font-medium text-[#b91c1c] hover:bg-[#fee2e2]"
                          >
                            Revoke
                          </button>
                        ) : (
                          <span className="text-sm text-[#646870]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
