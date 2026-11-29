import { requirePageUser } from '@/lib/data/auth';
import { getEmployeeNavCounts } from '@/lib/data/nav-counts';
import { WorkspaceShell, type NavItem } from '@/components/shell/WorkspaceShell';

export default async function EmployeeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requirePageUser(['employee', 'admin']);
  const counts = await getEmployeeNavCounts(ctx.userId, ctx.profile.role);

  const navItems: NavItem[] = [
    {
      href: '/app',
      label: 'Assigned groups',
      matchPrefixes: ['/app/groups/'],
      count: counts.assignedGroups,
    },
    { href: '/app/issues', label: 'Issues queue', count: counts.openIssues },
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
