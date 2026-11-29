import { redirect } from 'next/navigation';
import { hasAnyAdmin } from '@/lib/data/queries';
import { isServerConfigured } from '@/lib/security/env';
import { SetupAdminForm } from '@/components/auth/SetupAdminForm';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';

export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  if (!isServerConfigured()) {
    redirect('/');
  }

  const adminExists = await hasAnyAdmin();
  if (adminExists) {
    redirect('/login');
  }

  return (
    <main className="min-h-dvh flex items-center justify-center px-5 py-12 bg-[#f7f7f5]">
      <div className="w-full max-w-md rounded-md bg-[#ffffff] border border-[#e5e5e3] p-7 sm:p-8 space-y-6">
        <div>
          <div className="flex items-center gap-3 mb-4">
            <AdzohoLogo height={32} priority />
            <span className="text-base font-semibold text-[#141923]">Adzoho</span>
          </div>
          <h1 className="text-2xl font-semibold text-[#141923]">
            Initialize single admin
          </h1>
          <p className="text-sm text-[#4b5059] mt-1.5">
            This one-time setup locks once your admin account is created.
          </p>
        </div>

        <SetupAdminForm />
      </div>
    </main>
  );
}
