import Link from 'next/link';
import { inspectInviteForPage } from '@/lib/data/queries';
import { isServerConfigured } from '@/lib/security/env';
import { AcceptInviteForm } from '@/components/auth/AcceptInviteForm';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';

export const dynamic = 'force-dynamic';

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  if (!isServerConfigured() || !token || token.length < 20) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
        <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 space-y-4">
          <h1 className="text-2xl font-semibold text-[#141923]">Invalid invitation</h1>
          <p className="text-sm text-[#4b5059]">
            This invitation link is malformed or the workspace is not configured.
          </p>
          <Link href="/login" className="inline-block text-sm underline text-[#8a6216]">
            Go to sign in
          </Link>
        </div>
      </main>
    );
  }

  const result = await inspectInviteForPage(token);

  if (!result.ok) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
        <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 space-y-4">
          <h1 className="text-2xl font-semibold text-[#141923]">
            Invitation unavailable
          </h1>
          <p className="text-sm text-[#4b5059]">{result.invalidReason}</p>
          <Link href="/login" className="inline-block text-sm underline text-[#8a6216]">
            Sign in with an existing account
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
          <h1 className="text-2xl font-semibold text-[#141923]">Accept invitation</h1>
        </div>

        <AcceptInviteForm
          token={token}
          role={result.role}
          assignedDisplayName={result.displayName}
          nameLocked={result.nameLocked}
          requireEmailMatch={result.requireEmailMatch}
          groupName={result.groupName}
        />
      </div>
    </main>
  );
}
