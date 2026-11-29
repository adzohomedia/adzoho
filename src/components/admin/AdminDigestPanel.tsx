'use client';

import { useState } from 'react';
import type { AdminDigestSummary } from '@/lib/data/types';

export function AdminDigestPanel({
  resendConfigured,
}: {
  resendConfigured: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [digest, setDigest] = useState<AdminDigestSummary | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  async function handlePreview() {
    setLoading(true);
    setStatusMessage('');
    try {
      const res = await fetch('/api/admin/digest', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.error ?? 'Could not load digest preview.');
        return;
      }
      setDigest(data.digest as AdminDigestSummary);
    } finally {
      setLoading(false);
    }
  }

  async function handleSendNow() {
    setSending(true);
    setStatusMessage('');
    try {
      const res = await fetch('/api/admin/digest', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.error ?? 'Could not send digest.');
        return;
      }
      setDigest(data.digest as AdminDigestSummary);
      setStatusMessage(
        data.emailResult?.sent
          ? 'Digest email sent to your admin address.'
          : `Digest calculated (${data.emailResult?.reason ?? 'email provider not configured'}).`
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handlePreview()}
          disabled={loading}
          className="min-h-10 px-4 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-sm font-medium text-[#141923] hover:bg-[#f7f7f5] transition-colors"
        >
          {loading ? 'Loading preview...' : 'Preview digest'}
        </button>
        <button
          type="button"
          onClick={() => void handleSendNow()}
          disabled={sending}
          className="min-h-10 px-4 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60 transition-colors"
        >
          {sending
            ? 'Sending...'
            : resendConfigured
              ? 'Send digest email now'
              : 'Test digest run'}
        </button>
      </div>

      {statusMessage && (
        <p className="text-sm text-[#4b5059]" role="status">
          {statusMessage}
        </p>
      )}

      {digest && (
        <div className="p-4 bg-[#f7f7f5] rounded-md text-sm space-y-2">
          <div className="font-medium text-[#141923]">
            Summary: {digest.activeGroupCount} active groups ·{' '}
            {digest.openTicketCount} open issues · {digest.unreadByAdminCount} unread
            messages
          </div>
          {digest.slaBreachedGroups.length === 0 ? (
            <div className="text-[#15803d]">No SLA breaches detected.</div>
          ) : (
            <ul className="space-y-1 text-[#b91c1c]">
              {digest.slaBreachedGroups.map((g) => (
                <li key={g.id}>
                  {g.name} — SLA target {g.slaHours}h exceeded
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
