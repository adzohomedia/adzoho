import { requirePageUser } from '@/lib/data/auth';
import { WorkspaceShell, type NavItem } from '@/components/shell/WorkspaceShell';

const CLIENT_NAV: NavItem[] = [
  { href: '/portal', label: 'My projects', matchPrefix: true },
];

export default async function ClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requirePageUser(['client', 'admin']);

  return (
    <WorkspaceShell
      displayName={ctx.profile.display_name}
      role={ctx.profile.role}
      navItems={CLIENT_NAV}
    >
      {children}
    </WorkspaceShell>
  );
}
