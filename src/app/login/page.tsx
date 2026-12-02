import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuthenticatedContext, getHomePathForRole } from '@/lib/data/auth';
import { hasAnyAdmin } from '@/lib/data/queries';
import { isServerConfigured } from '@/lib/security/env';
import { createServerSupabaseClient, createServiceSupabaseClient } from '@/lib/supabase/server';
import type { UserRole } from '@/lib/data/types';
import { LoginForm } from '@/components/auth/LoginForm';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (!isServerConfigured()) {
    redirect('/');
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

  // Check if user already passed password auth (aal1) and needs aal2 TOTP verification
  let pendingMfaFactorId: string | null = null;
  let pendingRedirectTo = '/';
  if (hasSessionCookie) {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user && typeof supabase.auth.mfa?.getAuthenticatorAssuranceLevel === 'function') {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const verified = factors?.totp?.find((f) => f.status === 'verified');
        if (verified) {
          pendingMfaFactorId = verified.id;
          const service = createServiceSupabaseClient();
          const { data: prof } = await service
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .maybeSingle();
          if (prof?.role) {
            pendingRedirectTo = getHomePathForRole(prof.role as UserRole);
          }
        }
      }
    }
  }

  return (
    <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
      <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 sm:p-8 space-y-6">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <AdzohoLogo height={32} priority />
            <span className="text-base font-semibold text-[#141923]">Adzoho</span>
          </div>
          <h1 className="text-2xl font-semibold text-[#141923]">
            {pendingMfaFactorId ? 'Two-factor verification' : 'Sign in to Adzoho'}
          </h1>
        </div>

        <LoginForm
          initialMfaFactorId={pendingMfaFactorId}
          initialRedirectTo={pendingRedirectTo}
        />
      </div>
    </main>
  );
}
