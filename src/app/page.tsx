import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getAuthenticatedContext, getHomePathForRole } from '@/lib/data/auth';
import { hasAnyAdmin } from '@/lib/data/queries';
import { isServerConfigured } from '@/lib/security/env';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  if (!isServerConfigured()) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
        <div className="w-full max-w-lg rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <AdzohoLogo height={32} priority />
            <h1 className="text-2xl font-semibold text-[#141923]">Adzoho</h1>
          </div>
          <p className="text-[0.9375rem] text-[#4b5059]">
            Add your Supabase and encryption keys to{' '}
            <code className="mono text-sm">.env.local</code> or Vercel project settings.
          </p>
          <div className="p-4 bg-[#f9f9f8] border border-[#e5e5e3] rounded-md text-sm text-[#141923] space-y-1.5 mono">
            <div>NEXT_PUBLIC_SUPABASE_URL</div>
            <div>NEXT_PUBLIC_SUPABASE_ANON_KEY</div>
            <div>SUPABASE_SERVICE_ROLE_KEY</div>
            <div>MESSAGE_ENCRYPTION_KEY</div>
            <div>INVITE_SIGNING_SECRET</div>
            <div>ADMIN_SETUP_SECRET</div>
          </div>
          <p className="text-sm text-[#4b5059]">
            Once configured, refresh or open{' '}
            <Link href="/setup" className="underline text-[#8a6216]">
              /setup
            </Link>{' '}
            to initialize the admin account.
          </p>
        </div>
      </main>
    );
  }

  const adminExists = await hasAnyAdmin();
  if (!adminExists) {
    redirect('/setup');
  }

  const ctx = await getAuthenticatedContext();
  if (ctx) {
    redirect(getHomePathForRole(ctx.profile.role));
  }

  redirect('/login');
}
