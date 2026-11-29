'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, MessageSquare, Search, X } from 'lucide-react';
import type { UserRole } from '@/lib/data/types';

export interface QuickNavTarget {
  href: string;
  label: string;
}

interface QuickGroupItem {
  id: string;
  name: string;
  projectCode: string;
  unreadCount: number;
}

interface CommandItem {
  id: string;
  label: string;
  sublabel?: string;
  href: string;
  kind: 'group' | 'page';
  badge?: string;
}

export function CommandPalette({
  open,
  onClose,
  navItems,
  role,
}: {
  open: boolean;
  onClose: () => void;
  navItems: QuickNavTarget[];
  role: UserRole;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const inputId = useId();

  const [query, setQuery] = useState('');
  const [groups, setGroups] = useState<QuickGroupItem[]>([]);
  const [loadedGroups, setLoadedGroups] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (open && !el.open) {
      el.showModal();
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    const handleClose = () => {
      el.returnValue = '';
      onClose();
    };

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = el.open && isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && el.open && isOutside(e)) {
        el.close();
      }
      pressedOutside = false;
    };

    el.addEventListener('close', handleClose);
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointerup', onPointerUp);
    return () => {
      el.removeEventListener('close', handleClose);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointerup', onPointerUp);
    };
  }, [onClose]);

  useEffect(() => {
    if (!open || loadedGroups) return;
    let active = true;
    fetch('/api/groups/quick-list', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { groups: [] }))
      .then((data: { groups?: QuickGroupItem[] }) => {
        if (!active) return;
        setGroups(data.groups ?? []);
        setLoadedGroups(true);
      })
      .catch(() => {
        if (active) setLoadedGroups(true);
      });
    return () => {
      active = false;
    };
  }, [open, loadedGroups]);

  const groupBase =
    role === 'admin'
      ? '/admin/groups'
      : role === 'employee'
        ? '/app/groups'
        : '/portal/groups';

  const allItems: CommandItem[] = [
    ...groups.map((g) => ({
      id: `grp-${g.id}`,
      label: g.name,
      sublabel: g.projectCode,
      href: `${groupBase}/${g.id}`,
      kind: 'group' as const,
      badge: g.unreadCount > 0 ? `${g.unreadCount} unread` : undefined,
    })),
    ...navItems.map((item) => ({
      id: `nav-${item.href}`,
      label: item.label,
      sublabel: item.href,
      href: item.href,
      kind: 'page' as const,
    })),
    {
      id: 'nav-account',
      label: 'Account & password',
      sublabel: '/account',
      href: '/account',
      kind: 'page' as const,
    },
  ];

  const q = query.trim().toLowerCase();
  const filtered = q
    ? allItems.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.sublabel?.toLowerCase().includes(q) ?? false)
      )
    : allItems;

  const boundedIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  function navigateTo(href: string) {
    dialogRef.current?.close();
    router.push(href);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="p-0 overflow-hidden"
    >
      <div className="p-3 border-b border-[#e5e5e3] flex items-center gap-2.5 bg-[#ffffff]">
        <h1 id={titleId} className="visually-hidden">
          Quick jump command switcher
        </h1>
        <Search className="w-4 h-4 text-[#646870] shrink-0" aria-hidden="true" />
        <label htmlFor={inputId} className="visually-hidden">
          Jump to group or page
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((prev) =>
                filtered.length === 0 ? 0 : (prev + 1) % filtered.length
              );
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((prev) =>
                filtered.length === 0
                  ? 0
                  : (prev - 1 + filtered.length) % filtered.length
              );
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              const chosen = filtered[boundedIndex];
              if (chosen) navigateTo(chosen.href);
            }
          }}
          placeholder="Jump to group, issue queue, or settings..."
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          className="compact-input border-0 bg-transparent px-0 focus:outline-none text-sm text-[#141923]"
        />
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close quick jump"
          className="inline-flex items-center justify-center min-h-8 min-w-8 rounded text-[#646870] hover:bg-[#f7f7f5] hover:text-[#141923]"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-72 overflow-y-auto p-1.5 bg-[#ffffff]">
        {filtered.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#646870]">
            No matching groups or workspace views.
          </p>
        ) : (
          <ul role="listbox" aria-label="Workspace destinations" className="space-y-0.5">
            {filtered.map((item, idx) => {
              const selected = idx === boundedIndex;
              return (
                <li key={item.id} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigateTo(item.href)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-md text-left text-sm transition-colors ${
                      selected
                        ? 'bg-[#f3f2ed] text-[#141923]'
                        : 'text-[#4b5059] hover:bg-[#f7f7f5] hover:text-[#141923]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {item.kind === 'group' ? (
                        <MessageSquare
                          className={`w-3.5 h-3.5 shrink-0 ${
                            selected ? 'text-[#8a6216]' : 'text-[#646870]'
                          }`}
                          aria-hidden="true"
                        />
                      ) : (
                        <ArrowRight
                          className={`w-3.5 h-3.5 shrink-0 ${
                            selected ? 'text-[#8a6216]' : 'text-[#646870]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span className="font-medium truncate">{item.label}</span>
                      {item.sublabel && (
                        <span className="mono text-xs text-[#646870] truncate">
                          {item.sublabel}
                        </span>
                      )}
                    </span>
                    {item.badge && (
                      <span className="text-xs font-medium text-[#8a6216] shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="px-3 py-2 border-t border-[#e5e5e3] bg-[#f7f7f5] flex items-center justify-between text-[11px] text-[#646870]">
        <span>Use ↑ ↓ to navigate and Enter to open</span>
        <span className="mono">Esc to close</span>
      </div>
    </dialog>
  );
}
