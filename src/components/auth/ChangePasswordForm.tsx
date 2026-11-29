'use client';

import { useState, useId } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export function ChangePasswordForm() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  const currentId = useId();
  const newId = useId();
  const newHintId = useId();
  const confirmId = useId();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/account/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not update password.');
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Password updated.');
    } catch {
      setError('Network error while updating password.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor={currentId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Current password
        </label>
        <div className="relative">
          <input
            id={currentId}
            name="currentPassword"
            type={showCurrent ? 'text' : 'password'}
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setShowCurrent((v) => !v)}
            aria-pressed={showCurrent}
            aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-9 min-w-9 rounded text-[#646870] hover:bg-[#f7f7f5] hover:text-[#141923]"
          >
            {showCurrent ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div>
        <label
          htmlFor={newId}
          className="block text-sm font-medium text-[#141923] mb-1"
        >
          New password
        </label>
        <p id={newHintId} className="text-xs text-[#646870] mb-1.5">
          Use at least 10 characters with uppercase, lowercase, and a number.
        </p>
        <div className="relative">
          <input
            id={newId}
            name="newPassword"
            type={showNew ? 'text' : 'password'}
            required
            minLength={10}
            autoComplete="new-password"
            aria-describedby={newHintId}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            aria-pressed={showNew}
            aria-label={showNew ? 'Hide new password' : 'Show new password'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-9 min-w-9 rounded text-[#646870] hover:bg-[#f7f7f5] hover:text-[#141923]"
          >
            {showNew ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div>
        <label
          htmlFor={confirmId}
          className="block text-sm font-medium text-[#141923] mb-1.5"
        >
          Confirm new password
        </label>
        <div className="relative">
          <input
            id={confirmId}
            name="confirmPassword"
            type={showConfirm ? 'text' : 'password'}
            required
            minLength={10}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setShowConfirm((v) => !v)}
            aria-pressed={showConfirm}
            aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-h-9 min-w-9 rounded text-[#646870] hover:bg-[#f7f7f5] hover:text-[#141923]"
          >
            {showConfirm ? (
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
      {success && (
        <p role="status" className="text-sm text-[#15803d]">
          {success}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="min-h-10 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60 transition-colors"
      >
        {saving ? 'Updating...' : 'Update password'}
      </button>
    </form>
  );
}
