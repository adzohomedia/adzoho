'use client';

import { useState, useId } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';

export function SetupAdminForm() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('Agency Admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [setupSecret, setSetupSecret] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const secretId = useId();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName,
          email,
          password,
          setupSecret,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Setup failed.');
        return;
      }

      router.push('/login');
    } catch {
      setError('Network error during setup.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label
          htmlFor={nameId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Admin display name
        </label>
        <input
          id={nameId}
          name="displayName"
          type="text"
          required
          maxLength={80}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </div>

      <div>
        <label
          htmlFor={emailId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Admin email
        </label>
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
          htmlFor={passwordId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Password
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

      <div>
        <label
          htmlFor={secretId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Server setup passphrase
        </label>
        <p className="text-xs text-[#646870] mb-1.5">
          Enter the private setup passphrase configured for your workspace.
        </p>
        <input
          id={secretId}
          name="setupSecret"
          type="password"
          required
          autoComplete="off"
          value={setupSecret}
          onChange={(e) => setSetupSecret(e.target.value)}
        />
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
        {submitting ? 'Initializing...' : 'Create single admin account'}
      </button>
    </form>
  );
}
