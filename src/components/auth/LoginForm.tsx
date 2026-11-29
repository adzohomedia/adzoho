'use client';

import { useState, useId } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';

interface LoginFormProps {
  initialMfaFactorId?: string | null;
  initialRedirectTo?: string;
}

export function LoginForm({
  initialMfaFactorId = null,
  initialRedirectTo = '/',
}: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Two-factor TOTP challenge state
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(initialMfaFactorId);
  const [mfaRedirectTo, setMfaRedirectTo] = useState<string>(initialRedirectTo);
  const [totpCode, setTotpCode] = useState('');

  const emailId = useId();
  const passwordId = useId();
  const totpId = useId();
  const errorId = useId();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Sign in failed.');
        return;
      }

      if (data.mfaRequired && data.factorId) {
        setMfaFactorId(data.factorId as string);
        setMfaRedirectTo((data.redirectTo as string) || '/');
        setTotpCode('');
        return;
      }

      router.push(data.redirectTo || '/');
      router.refresh();
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyMfa(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!mfaFactorId) return;
    setError('');
    setSubmitting(true);

    try {
      const supabase = createBrowserSupabaseClient();
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({
        factorId: mfaFactorId,
      });
      if (chErr || !challenge) {
        setError(chErr?.message || 'Unable to verify authenticator challenge.');
        return;
      }

      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId: challenge.id,
        code: totpCode.replace(/\s+/g, ''),
      });
      if (verErr) {
        setError('Invalid 6-digit authenticator code.');
        return;
      }

      await fetch('/api/account/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'verified', factorId: mfaFactorId }),
      }).catch(() => {});

      router.push(mfaRedirectTo || '/');
      router.refresh();
    } catch {
      setError('Network error verifying authenticator code.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelMfa() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setMfaFactorId(null);
    setTotpCode('');
    setPassword('');
    setError('');
  }

  if (mfaFactorId) {
    return (
      <form
        onSubmit={handleVerifyMfa}
        className="space-y-5"
        aria-describedby={error ? errorId : undefined}
      >
        <div>
          <label
            htmlFor={totpId}
            className="block text-sm font-medium text-[#141923] mb-1"
          >
            Authenticator code
          </label>
          <p className="text-xs text-[#646870] mb-1.5">
            Enter the 6-digit code from your authenticator app to finish signing in.
          </p>
          <input
            id={totpId}
            name="totp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="[0-9\s]{6,8}"
            maxLength={8}
            autoFocus
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            placeholder="123456"
            className="mono"
          />
        </div>

        {error && (
          <p id={errorId} role="alert" className="text-sm text-[#b91c1c]">
            {error}
          </p>
        )}

        <div className="space-y-2.5">
          <button
            type="submit"
            disabled={submitting || totpCode.replace(/\s+/g, '').length < 6}
            className="w-full min-h-11 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60 transition-colors"
          >
            {submitting ? 'Verifying...' : 'Verify & continue'}
          </button>
          <button
            type="button"
            onClick={() => void handleCancelMfa()}
            className="w-full min-h-10 px-4 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-xs font-medium text-[#4b5059] hover:bg-[#f7f7f5]"
          >
            Use another account
          </button>
        </div>
      </form>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5"
      aria-describedby={error ? errorId : undefined}
    >
      <div>
        <label
          htmlFor={emailId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Email address
        </label>
        <input
          id={emailId}
          name="email"
          type="email"
          required
          autoComplete="username"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="next"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>

      <div>
        <label
          htmlFor={passwordId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Password
        </label>
        <div className="relative">
          <input
            id={passwordId}
            name="password"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="current-password"
            enterKeyHint="done"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="pr-12"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-9 min-w-9 rounded text-[#646870] hover:bg-[#f7f7f5] hover:text-[#141923]"
          >
            {showPassword ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {error && (
        <p id={errorId} role="alert" className="text-sm text-[#b91c1c]">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-11 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60 transition-colors"
      >
        {submitting ? 'Signing in...' : 'Sign in'}
      </button>
    </form>
  );
}
