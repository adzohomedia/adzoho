'use client';

import { useState, useEffect, useId } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Menu,
  LogOut,
  LayoutDashboard,
  MessageSquare,
  CircleAlert,
  Users,
  MailPlus,
  ScrollText,
  Settings,
  UserCog,
  Search,
} from 'lucide-react';
import { AdzohoLogo } from '@/components/brand/AdzohoLogo';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { NotificationBridge } from '@/components/notifications/NotificationBridge';
import type { UserRole } from '@/lib/data/types';

export interface NavItem {
  href: string;
  label: string;
  matchPrefix?: boolean;
  matchPrefixes?: string[];
  count?: number;
}

interface WorkspaceShellProps {
  displayName: string;
  role: UserRole;
  navItems: NavItem[];
  children: React.ReactNode;
}

const ROLE_LABEL: Record<UserRole, string> = {
  admin: 'Admin',
  employee: 'Team',
  client: 'Client',
};

function renderNavIcon(href: string, active: boolean) {
  const cls = `w-4 h-4 shrink-0 ${active ? 'text-[#8a6216]' : 'text-[#646870]'}`;
  if (href === '/admin') return <LayoutDashboard className={cls} aria-hidden="true" />;
  if (href === '/admin/groups' || href === '/app' || href === '/portal') {
    return <MessageSquare className={cls} aria-hidden="true" />;
  }
  if (href === '/admin/issues' || href === '/app/issues') {
    return <CircleAlert className={cls} aria-hidden="true" />;
  }
  if (href === '/admin/members') return <Users className={cls} aria-hidden="true" />;
  if (href === '/admin/invites') return <MailPlus className={cls} aria-hidden="true" />;
  if (href === '/admin/audit') return <ScrollText className={cls} aria-hidden="true" />;
  if (href === '/admin/settings') return <Settings className={cls} aria-hidden="true" />;
  return <LayoutDashboard className={cls} aria-hidden="true" />;
}

export function WorkspaceShell({
  displayName,
  role,
  navItems,
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const menuId = useId();
  const [signingOut, setSigningOut] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{
    targetHref: string;
    fromPath: string;
  } | null>(null);

  const effectivePath =
    pendingNav && pendingNav.fromPath === pathname ? pendingNav.targetHref : pathname;

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isActive = (item: NavItem) => {
    if (effectivePath === item.href) return true;
    if (item.matchPrefixes?.some((prefix) => effectivePath.startsWith(prefix))) {
      return true;
    }
    if (item.matchPrefix) {
      return effectivePath.startsWith(`${item.href}/`);
    }
    return false;
  };

  async function handleSignOut() {
    setSigningOut(true);
    try {
      window.AdzohoAndroid?.onSignedOut?.();
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  const isMessengerRoute =
    pathname === '/portal' ||
    pathname.startsWith('/portal/groups') ||
    pathname === '/app' ||
    pathname.startsWith('/app/groups') ||
    pathname === '/admin/groups' ||
    pathname.startsWith('/admin/groups/');

  const userInitial = displayName.trim().charAt(0).toLocaleUpperCase() || 'U';
  const homeHref = role === 'admin' ? '/admin' : role === 'employee' ? '/app' : '/portal';

  return (
    <div
      className={`${
        isMessengerRoute ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      } flex flex-col md:flex-row bg-[#ffffff] text-[#141923]`}
    >
      {/* Mobile Header */}
      <header className="md:hidden shrink-0 flex items-center justify-between px-4 py-3 bg-[#ffffff] border-b border-[#e5e5e3]">
        <Link href={homeHref} className="flex items-center gap-2.5">
          <AdzohoLogo height={24} />
          <span className="font-semibold text-base text-[#141923]">Adzoho</span>
        </Link>

        <nav aria-label="Mobile navigation" className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Quick jump"
            className="inline-flex items-center justify-center min-h-10 min-w-10 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-[#4b5059] hover:bg-[#f7f7f5] hover:text-[#141923]"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            popoverTarget={menuId}
            popoverTargetAction="toggle"
            aria-controls={menuId}
            className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-sm font-medium text-[#141923] hover:bg-[#f7f7f5]"
          >
            <Menu className="w-4 h-4" aria-hidden="true" />
            <span>Menu</span>
          </button>

          <div
            id={menuId}
            popover="auto"
            className="fixed inset-x-4 top-16 p-4 bg-[#ffffff] border border-[#e5e5e3] rounded-md shadow-lg"
          >
            <ul className="space-y-1">
              {navItems.map((item) => {
                const active = isActive(item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() =>
                        setPendingNav({ targetHref: item.href, fromPath: pathname })
                      }
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm transition-colors ${
                        active
                          ? 'bg-[#f1f0ec] font-medium text-[#141923]'
                          : 'text-[#4b5059] hover:bg-[#f7f7f5] hover:text-[#141923]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        {renderNavIcon(item.href, active)}
                        <span>{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && item.count > 0 && (
                        <span className="text-xs text-[#646870] tabular-nums">
                          {item.count}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 pt-3 border-t border-[#e5e5e3] flex items-center justify-between">
              <Link href="/account" className="text-sm hover:underline">
                <div className="font-medium text-[#141923]">{displayName}</div>
                <div className="text-xs text-[#646870]">{ROLE_LABEL[role]}</div>
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-md border border-[#d2d1cd] text-sm text-[#4b5059] hover:bg-[#f7f7f5] hover:text-[#141923]"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </nav>
      </header>

      {/* Sticky Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 md:shrink-0 md:sticky md:top-0 md:h-dvh md:flex-col justify-between bg-[#f7f7f5] border-r border-[#e5e5e3] px-3 py-4">
        <div className="min-h-0 flex-1 flex flex-col">
          <div className="mb-4 px-2 space-y-3">
            <Link href={homeHref} className="flex items-center gap-2.5">
              <AdzohoLogo height={28} />
              <div>
                <div className="font-semibold text-sm text-[#141923] leading-tight">
                  Adzoho
                </div>
                <div className="text-xs text-[#646870] leading-tight mt-0.5">
                  {ROLE_LABEL[role]} workspace
                </div>
              </div>
            </Link>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-[#e5e5e3] bg-[#ffffff] text-xs text-[#646870] hover:border-[#d2d1cd] hover:text-[#141923] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Quick jump</span>
              </span>
              <kbd className="mono text-[11px] text-[#646870]">⌘K</kbd>
            </button>
          </div>

          <nav aria-label="Primary" className="flex-1 overflow-y-auto">
            <ul className="space-y-0.5">
              {navItems.map((item) => {
                const active = isActive(item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() =>
                        setPendingNav({ targetHref: item.href, fromPath: pathname })
                      }
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-sm transition-colors ${
                        active
                          ? 'bg-[#ffffff] font-medium text-[#141923] border-l-2 border-[#8a6216]'
                          : 'text-[#4b5059] hover:bg-[#efeeea] hover:text-[#141923] border-l-2 border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        {renderNavIcon(item.href, active)}
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && item.count > 0 && (
                        <span
                          className={`text-xs tabular-nums shrink-0 ${
                            active ? 'text-[#8a6216] font-medium' : 'text-[#646870]'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        {/* Sticky Footer Account Block */}
        <div className="pt-3 mt-3 border-t border-[#e5e5e3] shrink-0 space-y-1">
          <NotificationBridge pathname={pathname} role={role} />
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <span
              aria-hidden="true"
              className="w-7 h-7 rounded-sm bg-[#141923] text-[#ffffff] text-xs font-semibold flex items-center justify-center shrink-0"
            >
              {userInitial}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#141923] truncate leading-tight">
                {displayName}
              </div>
              <div className="text-xs text-[#646870] leading-tight mt-0.5">
                {ROLE_LABEL[role]}
              </div>
            </div>
          </div>

          <Link
            href="/account"
            onClick={() =>
              setPendingNav({ targetHref: '/account', fromPath: pathname })
            }
            aria-current={effectivePath === '/account' ? 'page' : undefined}
            className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
              effectivePath === '/account'
                ? 'bg-[#ffffff] font-medium text-[#141923]'
                : 'text-[#4b5059] hover:bg-[#efeeea] hover:text-[#141923]'
            }`}
          >
            <UserCog className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Account & password</span>
          </Link>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs text-[#4b5059] hover:bg-[#fef2f2] hover:text-[#b91c1c] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      {isMessengerRoute ? (
        <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#ffffff] overflow-hidden">
          {children}
        </main>
      ) : (
        <main className="flex-1 min-w-0 bg-[#ffffff]">
          <div className="max-w-6xl mx-auto px-5 py-6 md:px-8 md:py-8">
            {children}
          </div>
        </main>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navItems={navItems.map((n) => ({ href: n.href, label: n.label }))}
        role={role}
      />
    </div>
  );
}
