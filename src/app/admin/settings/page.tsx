import { requirePageUser } from '@/lib/data/auth';
import { AdminDigestPanel } from '@/components/admin/AdminDigestPanel';
import { AdminSecurityCheckPanel } from '@/components/admin/AdminSecurityCheckPanel';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  const ctx = await requirePageUser(['admin']);
  const resendConfigured = Boolean(process.env.RESEND_API_KEY);
  const inboundSecretConfigured = Boolean(process.env.INBOUND_RELAY_SECRET);
  const upstashConfigured = Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
  const rotationConfigured = Boolean(process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS);
  const adminPinnedEmail = process.env.ADMIN_EMAIL;

  return (
    <div className="space-y-8 max-w-3xl">
      <header>
        <h1 className="text-2xl font-semibold text-[#141923]">Workspace settings</h1>
        <p className="text-sm text-[#4b5059] mt-1">
          Security posture, encryption status, and email delivery configuration.
        </p>
      </header>

      <section className="pt-6 border-t border-[#e5e5e3] space-y-4">
        <h2 className="text-base font-semibold text-[#141923]">Security configuration</h2>
        <dl className="divide-y divide-[#e5e5e3] text-sm">
          <div className="py-3 flex flex-wrap items-center justify-between gap-4">
            <dt className="text-[#4b5059]">Single admin account</dt>
            <dd className="font-medium text-[#141923] text-right">
              {ctx.profile.display_name}
              {adminPinnedEmail ? (
                <span className="mono text-xs text-[#646870] ml-2">
                  ({adminPinnedEmail})
                </span>
              ) : null}
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-[#4b5059]">Database admin lock</dt>
            <dd className="text-[#15803d] text-xs font-medium shrink-0">
              Enforced via unique partial index
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-[#4b5059]">Message & email encryption</dt>
            <dd className="text-[#15803d] text-xs font-medium shrink-0">
              AES-256-GCM active{rotationConfigured ? ' (rotation key loaded)' : ''}
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-[#4b5059]">Suspended member lock</dt>
            <dd className="text-[#15803d] text-xs font-medium shrink-0">
              Dual DB + Supabase Auth ban
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-[#4b5059]">Distributed rate limiting</dt>
            <dd className="text-xs font-medium text-[#4b5059] shrink-0">
              {upstashConfigured
                ? 'Upstash Redis active'
                : 'In-memory IP + HMAC limits active'}
            </dd>
          </div>
        </dl>
        <div className="pt-2">
          <AdminSecurityCheckPanel />
        </div>
      </section>

      <section className="pt-6 border-t border-[#e5e5e3] space-y-3">
        <h2 className="text-base font-semibold text-[#141923]">
          Domain & email relay status
        </h2>
        <p className="text-sm text-[#4b5059] leading-6">
          Messenger threads, single-use invite links, issues, and private uploads work
          out of the box without exposing emails.
        </p>
        <div className="p-4 bg-[#f7f7f5] rounded-md text-sm space-y-2 text-[#141923]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#4b5059]">Outbound notifications (Resend)</span>
            <span className="font-medium text-xs text-[#141923]">
              {resendConfigured ? 'Configured' : 'Not configured — copy invite links'}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#4b5059]">Inbound email relay (/api/relay/inbound)</span>
            <span className="font-medium text-xs text-[#141923]">
              {inboundSecretConfigured
                ? 'Webhook secret set'
                : 'Ready — attach custom domain MX later'}
            </span>
          </div>
          <p className="text-xs text-[#646870] pt-1">
            Because <span className="mono">*.vercel.app</span> subdomains do not allow
            custom MX DNS records, email inbox replies activate once you connect a
            custom domain.
          </p>
        </div>
      </section>

      <section className="pt-6 border-t border-[#e5e5e3] space-y-3">
        <h2 className="text-base font-semibold text-[#141923]">Daily admin digest</h2>
        <p className="text-sm text-[#4b5059]">
          Scheduled via <span className="mono">vercel.json</span> daily at 09:00 UTC
          using <span className="mono">CRON_SECRET</span>. Preview or run a check
          below.
        </p>
        <AdminDigestPanel resendConfigured={resendConfigured} />
      </section>
    </div>
  );
}
