import { requirePageUser } from '@/lib/data/auth';
import { getAdminNavCounts, getEmployeeNavCounts } from '@/lib/data/nav-counts';
import { WorkspaceShell, type NavItem } from '@/components/shell/WorkspaceShell';
import { ChangePasswordForm } from '@/components/auth/ChangePasswordForm';
import { MfaSettingsPanel } from '@/components/auth/MfaSettingsPanel';

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const ctx = await requirePageUser(['admin', 'employee', 'client']);

  let navItems: NavItem[];
  if (ctx.profile.role === 'admin') {
    const counts = await getAdminNavCounts();
    navItems = [
      { href: '/admin', label: 'Overview' },
      { href: '/admin/groups', label: 'Groups', matchPrefix: true, count: counts.activeGroups },
      { href: '/admin/issues', label: 'Issues', count: counts.openIssues },
      { href: '/admin/members', label: 'Members' },
      { href: '/admin/invites', label: 'Invites', count: counts.pendingInvites },
      { href: '/admin/audit', label: 'Audit log' },
      { href: '/admin/settings', label: 'Settings' },
    ];
  } else if (ctx.profile.role === 'employee') {
    const counts = await getEmployeeNavCounts(ctx.userId, ctx.profile.role);
    navItems = [
      {
        href: '/app',
        label: 'Assigned groups',
        matchPrefixes: ['/app/groups/'],
        count: counts.assignedGroups,
      },
      { href: '/app/issues', label: 'Issues queue', count: counts.openIssues },
    ];
  } else {
    navItems = [{ href: '/portal', label: 'My projects', matchPrefix: true }];
  }

  return (
    <WorkspaceShell
      displayName={ctx.profile.display_name}
      role={ctx.profile.role}
      navItems={navItems}
    >
      <div className="space-y-8 max-w-3xl">
        <header>
          <h1 className="text-2xl font-semibold text-[#141923]">Account & password</h1>
          <p className="text-sm text-[#4b5059] mt-1">
            Your display name is set by the workspace administrator.
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-[16rem_1fr] gap-8 items-start pt-6 border-t border-[#e5e5e3]">
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[#141923]">Workspace identity</h2>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-[#646870]">Visible display name</dt>
                <dd className="font-medium text-[#141923] mt-0.5">
                  {ctx.profile.display_name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#646870]">Role</dt>
                <dd className="text-[#141923] mt-0.5">
                  {ctx.profile.role === 'admin'
                    ? 'Administrator'
                    : ctx.profile.role === 'employee'
                      ? 'Agency team'
                      : 'Client'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#646870]">Contact privacy</dt>
                <dd className="text-sm text-[#15803d] font-medium mt-0.5">
                  Email hidden from group members
                </dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="pwd-heading" className="space-y-4">
            <h2 id="pwd-heading" className="text-base font-semibold text-[#141923]">
              Change password
            </h2>
            <ChangePasswordForm />
          </section>
        </div>

        <section
          aria-labelledby="mfa-heading"
          className="pt-6 border-t border-[#e5e5e3] space-y-4"
        >
          <div>
            <h2 id="mfa-heading" className="text-base font-semibold text-[#141923]">
              Two-factor authentication (TOTP)
            </h2>
            <p className="text-sm text-[#4b5059] mt-0.5">
              Require an authenticator app code alongside your password when signing in.
            </p>
          </div>
          <MfaSettingsPanel />
        </section>
      </div>
    </WorkspaceShell>
  );
}
