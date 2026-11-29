'use client';

import { useEffect, useId, useState } from 'react';
import { Check, Copy, ShieldCheck, Smartphone } from 'lucide-react';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import { NativeDialog } from '@/components/ui/NativeDialog';

interface VerifiedFactor {
  id: string;
  friendlyName: string;
  createdAt: string;
}

export function MfaSettingsPanel() {
  const [loading, setLoading] = useState(true);
  const [factors, setFactors] = useState<VerifiedFactor[]>([]);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Enrollment state
  const [enrolling, setEnrolling] = useState(false);
  const [pendingFactorId, setPendingFactorId] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [manualSecret, setManualSecret] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Disable dialog
  const [disableTarget, setDisableTarget] = useState<VerifiedFactor | null>(null);
  const [disabling, setDisabling] = useState(false);

  const codeInputId = useId();
  const secretRegionId = useId();

  async function loadVerifiedFactors(): Promise<{
    verified: VerifiedFactor[];
    error: string;
  }> {
    const supabase = createBrowserSupabaseClient();
    const { data, error: listErr } = await supabase.auth.mfa.listFactors();
    if (listErr || !data) {
      return {
        verified: [],
        error: listErr?.message || 'Unable to inspect authenticator factors.',
      };
    }
    const totpFactors = (data.totp ?? []) as Array<{
      id: string;
      status: string;
      friendly_name?: string;
      created_at: string;
    }>;
    const verified = totpFactors
      .filter((f) => f.status === 'verified')
      .map((f) => ({
        id: f.id,
        friendlyName: f.friendly_name || 'Authenticator app',
        createdAt: f.created_at,
      }));
    return { verified, error: '' };
  }

  async function refreshFactors() {
    setLoading(true);
    setError('');
    try {
      const result = await loadVerifiedFactors();
      if (result.error) {
        setError(result.error);
        return;
      }
      setFactors(result.verified);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void loadVerifiedFactors().then((result) => {
      if (cancelled) return;
      if (result.error) {
        setError(result.error);
      } else {
        setFactors(result.verified);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleStartEnroll() {
    setError('');
    setStatusMsg('');
    setEnrolling(true);
    try {
      const supabase = createBrowserSupabaseClient();
      // Remove stale unverified TOTP factors so re-enrollment succeeds cleanly
      const existing = await supabase.auth.mfa.listFactors();
      for (const f of existing.data?.all ?? []) {
        if (f.factor_type === 'totp' && f.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
      }

      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Adzoho Authenticator',
      });

      if (enrollErr || !data) {
        setError(enrollErr?.message || 'Could not initialize authenticator setup.');
        return;
      }

      setPendingFactorId(data.id);
      setQrCode(data.totp.qr_code);
      setManualSecret(data.totp.secret);
      setVerifyCode('');
    } finally {
      setEnrolling(false);
    }
  }

  async function handleVerifyEnroll(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pendingFactorId || verifyCode.trim().length < 6) return;
    setError('');
    setVerifying(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({
        factorId: pendingFactorId,
      });
      if (chErr || !challenge) {
        setError(chErr?.message || 'Could not start verification challenge.');
        return;
      }

      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: pendingFactorId,
        challengeId: challenge.id,
        code: verifyCode.replace(/\s+/g, ''),
      });
      if (verErr) {
        setError('Invalid 6-digit code. Check your authenticator clock and retry.');
        return;
      }

      await fetch('/api/account/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'enrolled', factorId: pendingFactorId }),
      });

      setPendingFactorId('');
      setQrCode('');
      setManualSecret('');
      setVerifyCode('');
      setStatusMsg('Two-factor authentication is active on your account.');
      await refreshFactors();
    } finally {
      setVerifying(false);
    }
  }

  async function handleCancelPending() {
    const supabase = createBrowserSupabaseClient();
    if (pendingFactorId) {
      await supabase.auth.mfa.unenroll({ factorId: pendingFactorId }).catch(() => {});
    }
    setPendingFactorId('');
    setQrCode('');
    setManualSecret('');
    setVerifyCode('');
    setError('');
  }

  async function handleCopySecret() {
    if (!manualSecret) return;
    try {
      await navigator.clipboard.writeText(manualSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      setError('Clipboard unavailable. Select and copy the key manually.');
    }
  }

  async function handleConfirmDisable() {
    if (!disableTarget) return;
    setDisabling(true);
    setError('');
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: unErr } = await supabase.auth.mfa.unenroll({
        factorId: disableTarget.id,
      });
      if (unErr) {
        setError(unErr.message || 'Could not remove 2FA factor.');
        return;
      }
      // Refresh session immediately to sync downgraded aal level cleanly
      await supabase.auth.refreshSession();
      await fetch('/api/account/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'removed', factorId: disableTarget.id }),
      });

      setDisableTarget(null);
      setStatusMsg('Two-factor authentication has been removed.');
      await refreshFactors();
    } finally {
      setDisabling(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          {factors.length > 0 ? (
            <>
              <ShieldCheck className="w-4 h-4 text-[#15803d]" aria-hidden="true" />
              <span className="font-medium text-[#15803d]">
                Authenticator app active (aal2)
              </span>
            </>
          ) : (
            <>
              <Smartphone className="w-4 h-4 text-[#646870]" aria-hidden="true" />
              <span className="text-[#4b5059]">
                {loading ? 'Checking 2FA status...' : 'Not enabled — password only'}
              </span>
            </>
          )}
        </div>

        {!loading && factors.length === 0 && !pendingFactorId && (
          <button
            type="button"
            onClick={() => void handleStartEnroll()}
            disabled={enrolling}
            className="min-h-10 px-4 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60 transition-colors"
          >
            {enrolling ? 'Preparing QR...' : 'Enable authenticator 2FA'}
          </button>
        )}
      </div>

      {factors.length > 0 && (
        <ul className="divide-y divide-[#e5e5e3] border border-[#e5e5e3] rounded-md bg-[#f9f9f8]">
          {factors.map((f) => (
            <li
              key={f.id}
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <div>
                <div className="font-medium text-[#141923]">{f.friendlyName}</div>
                <div className="text-xs text-[#646870]">
                  TOTP hardware/app factor required at sign in
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDisableTarget(f)}
                className="min-h-9 px-3 rounded border border-[#fecaca] bg-[#fef2f2] text-xs font-medium text-[#b91c1c] hover:bg-[#fee2e2]"
              >
                Disable 2FA
              </button>
            </li>
          ))}
        </ul>
      )}

      {pendingFactorId && qrCode && (
        <form
          onSubmit={handleVerifyEnroll}
          className="p-5 border border-[#e5e5e3] rounded-md bg-[#f9f9f8] space-y-4"
        >
          <div className="text-sm font-medium text-[#141923]">
            Scan with Google Authenticator, 1Password, or Apple Passwords
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="bg-[#ffffff] border border-[#e5e5e3] p-2 rounded-md w-fit shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrCode}
                alt="Authenticator setup QR code"
                width={152}
                height={152}
                className="block w-[152px] h-[152px]"
              />
            </div>

            <div className="space-y-2 min-w-0 flex-1">
              <div className="text-xs text-[#4b5059]">
                If you cannot scan the QR code, enter this setup key manually:
              </div>
              <div className="flex items-center gap-2">
                <code
                  id={secretRegionId}
                  className="mono text-xs px-2.5 py-1.5 bg-[#ffffff] border border-[#d2d1cd] rounded break-all select-all text-[#141923]"
                >
                  {manualSecret}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopySecret()}
                  aria-label="Copy setup key"
                  className="inline-flex items-center gap-1 min-h-9 px-2.5 rounded border border-[#d2d1cd] bg-[#ffffff] text-xs font-medium text-[#141923] hover:bg-[#f7f7f5] shrink-0"
                >
                  {copiedSecret ? (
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
            </div>
          </div>

          <div className="max-w-xs space-y-1.5">
            <label
              htmlFor={codeInputId}
              className="block text-sm font-medium text-[#141923]"
            >
              Enter 6-digit verification code
            </label>
            <input
              id={codeInputId}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              pattern="[0-9\s]{6,8}"
              maxLength={8}
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value)}
              placeholder="123456"
              className="mono"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={verifying || verifyCode.replace(/\s+/g, '').length < 6}
              className="min-h-10 px-4 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60"
            >
              {verifying ? 'Verifying...' : 'Verify & activate 2FA'}
            </button>
            <button
              type="button"
              onClick={() => void handleCancelPending()}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-sm text-[#141923] hover:bg-[#f7f7f5]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm text-[#b91c1c]">
          {error}
        </p>
      )}
      {statusMsg && (
        <p role="status" className="text-sm text-[#15803d]">
          {statusMsg}
        </p>
      )}

      <NativeDialog
        open={Boolean(disableTarget)}
        onClose={() => setDisableTarget(null)}
        title="Disable two-factor authentication"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#4b5059]">
            Removing <strong className="text-[#141923]">{disableTarget?.friendlyName}</strong>{' '}
            reverts your account to password-only sign in.
          </p>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              autoFocus
              onClick={() => setDisableTarget(null)}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923]"
            >
              Keep 2FA
            </button>
            <button
              type="button"
              disabled={disabling}
              onClick={() => void handleConfirmDisable()}
              className="min-h-10 px-4 rounded-md bg-[#b91c1c] text-[#ffffff] text-sm font-medium hover:bg-[#991b1b] disabled:opacity-60"
            >
              {disabling ? 'Removing...' : 'Disable 2FA'}
            </button>
          </div>
        </div>
      </NativeDialog>
    </div>
  );
}
