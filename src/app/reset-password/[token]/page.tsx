import Link from 'next/link';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { hashPasswordResetToken } from '@/lib/security/crypto';
import { isServerConfigured } from '@/lib/security/env';
import { ResetPasswordForm } from '@/components/auth/ResetPasswordForm';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';

export const dynamic = 'force-dynamic';

async function inspectResetToken(token: string): Promise<string | null> {
  const service = createServiceSupabaseClient();
  const tokenHash = hashPasswordResetToken(token);

  const { data: row } = await service
    .from('password_reset_tokens')
    .select('expires_at, used_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!row) return 'This password reset link does not exist.';
  if (row.used_at) return 'This password reset link has already been used.';
  if (new Date(row.expires_at as string).getTime() <= Date.now()) {
    return 'This password reset link has expired.';
  }
  return null;
}

export default async function ResetPasswordPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  if (!isServerConfigured() || !token || token.length < 20) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
        <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 space-y-4">
          <h1 className="text-2xl font-semibold text-[#141923]">Invalid reset link</h1>
          <Link href="/login" className="inline-block text-sm underline text-[#8a6216]">
            Back to sign in
          </Link>
        </div>
      </main>
    );
  }

  const invalidReason = await inspectResetToken(token);
  if (invalidReason) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
        <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 space-y-4">
          <h1 className="text-2xl font-semibold text-[#141923]">
            Reset link unavailable
          </h1>
          <p className="text-sm text-[#4b5059]">{invalidReason}</p>
          <Link href="/login" className="inline-block text-sm underline text-[#8a6216]">
            Return to sign in
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
      <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 sm:p-8 space-y-6">
        <div>
          <div className="flex items-center gap-3 mb-4">
            <AdzohoLogo height={32} priority />
            <span className="text-base font-semibold text-[#141923]">Adzoho</span>
          </div>
          <h1 className="text-2xl font-semibold text-[#141923]">Reset password</h1>
          <p className="text-sm text-[#4b5059] mt-1">
            Single-use reset link issued by your workspace administrator.
          </p>
        </div>

        <ResetPasswordForm token={token} />
      </div>
    </main>
  );
}
