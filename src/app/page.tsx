import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuthenticatedContext, getHomePathForRole } from '@/lib/data/auth';
import { hasAnyAdmin } from '@/lib/data/queries';
import { isServerConfigured } from '@/lib/security/env';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  if (!isServerConfigured()) {
    return (
      <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
        <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 sm:p-8 space-y-4">
          <div className="flex items-center gap-3">
            <AdzohoLogo height={32} priority />
            <h1 className="text-xl font-semibold text-[#141923]">Adzoho</h1>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-medium text-[#141923]">
              Workspace unavailable
            </h2>
            <p className="text-sm text-[#4b5059]">
              This private portal is currently offline for maintenance. Please
              check back shortly or contact your agency administrator.
            </p>
          </div>
        </div>
      </main>
    );
  }

  const cookieStore = await cookies();
  const hasSessionCookie = cookieStore.getAll().some((c) => c.name.startsWith('sb-'));

  const [adminExists, ctx] = await Promise.all([
    hasAnyAdmin(),
    hasSessionCookie ? getAuthenticatedContext() : Promise.resolve(null),
  ]);
  if (!adminExists) {
    redirect('/setup');
  }

  if (ctx) {
    redirect(getHomePathForRole(ctx.profile.role));
  }

  redirect('/login');
}
