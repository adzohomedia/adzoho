import { requirePageUser } from '@/lib/data/auth';
import { getAdminNavCounts } from '@/lib/data/nav-counts';
import { WorkspaceShell, type NavItem } from '@/components/shell/WorkspaceShell';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [ctx, counts] = await Promise.all([
    requirePageUser(['admin']),
    getAdminNavCounts(),
  ]);

  const navItems: NavItem[] = [
    { href: '/admin', label: 'Overview' },
    { href: '/admin/groups', label: 'Groups', matchPrefix: true, count: counts.activeGroups },
    { href: '/admin/issues', label: 'Issues', count: counts.openIssues },
    { href: '/admin/members', label: 'Members' },
    { href: '/admin/invites', label: 'Invites', count: counts.pendingInvites },
    { href: '/admin/audit', label: 'Audit log' },
    { href: '/admin/settings', label: 'Settings' },
  ];

  return (
    <WorkspaceShell
      displayName={ctx.profile.display_name}
      role={ctx.profile.role}
      navItems={navItems}
    >
      {children}
    </WorkspaceShell>
  );
}
