'use client';

import { useState, useId } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';

interface AcceptInviteFormProps {
  token: string;
  role: 'employee' | 'client';
  assignedDisplayName: string;
  nameLocked: boolean;
  requireEmailMatch: boolean;
  groupName: string | null;
}

export function AcceptInviteForm({
  token,
  role,
  assignedDisplayName,
  nameLocked,
  requireEmailMatch,
  groupName,
}: AcceptInviteFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState(assignedDisplayName);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const emailId = useId();
  const nameId = useId();
  const passwordId = useId();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/invites/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          email,
          displayName: nameLocked ? assignedDisplayName : displayName,
          password,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not accept invitation.');
        return;
      }

      router.push(data.redirectTo || '/');
      router.refresh();
    } catch {
      setError('Network error while activating account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="p-3.5 bg-[#f7f7f5] rounded-md text-sm text-[#141923] space-y-1">
        <div>
          Role:{' '}
          <span className="font-medium">
            {role === 'employee' ? 'Agency Team' : 'Client'}
          </span>
        </div>
        {groupName && (
          <div>
            Group: <span className="font-medium">{groupName}</span>
          </div>
        )}
        <div className="text-[#646870] text-xs pt-0.5">
          Your email stays hidden from other group members.
        </div>
      </div>

      <div>
        <label
          htmlFor={emailId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Your email address
        </label>
        {requireEmailMatch && (
          <p className="text-xs text-[#646870] mb-1.5">
            Enter the exact email address the administrator invited.
          </p>
        )}
        <input
          id={emailId}
          name="email"
          type="email"
          required
          autoComplete="email"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>

      <div>
        <label
          htmlFor={nameId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Display name shown to group members
        </label>
        {nameLocked ? (
          <>
            <input
              id={nameId}
              type="text"
              value={assignedDisplayName}
              readOnly
              className="bg-[#f7f7f5] text-[#4b5059]"
            />
            <p className="text-xs text-[#646870] mt-1">
              Fixed by administrator.
            </p>
          </>
        ) : (
          <input
            id={nameId}
            name="displayName"
            type="text"
            required
            maxLength={80}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        )}
      </div>

      <div>
        <label
          htmlFor={passwordId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Choose a password
        </label>
        <p className="text-xs text-[#646870] mb-1.5">
          At least 10 characters with uppercase, lowercase, and a number.
        </p>
        <div className="relative">
          <input
            id={passwordId}
            name="password"
            type={showPassword ? 'text' : 'password'}
            required
            minLength={10}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="pr-12"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-10 min-w-10 rounded text-[#646870] hover:bg-[#f7f7f5] hover:text-[#141923]"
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
        <p role="alert" className="text-sm text-[#b91c1c]">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-11 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60 transition-colors"
      >
        {submitting ? 'Activating account...' : 'Accept invitation'}
      </button>
    </form>
  );
}
