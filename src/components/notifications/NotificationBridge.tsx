'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, BellOff, X } from 'lucide-react';
import type { NotificationEventDTO } from '@/lib/data/notifications';
import type { UserRole } from '@/lib/data/types';

declare global {
  interface Window {
    AdzohoAndroid?: {
      onSessionReady?: (
        token: string,
        displayName: string,
        role: string,
        serverTime: string
      ) => void;
      onSignedOut?: () => void;
    };
  }
}

function playSubtleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {
    // Ignore autoplay/audio-policy blocks before first gesture
  }
}

export function NotificationBridge({
  pathname,
  role,
}: {
  pathname: string;
  role: UserRole;
}) {
  const [permission, setPermission] = useState<string>('unsupported');
  const [toasts, setToasts] = useState<NotificationEventDTO[]>([]);
  const [isAndroidApp, setIsAndroidApp] = useState(false);

  const cursorRef = useRef<string>(new Date().toISOString());
  const seenIdsRef = useRef<Set<string>>(new Set());
  const pathnameRef = useRef<string>(pathname);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  // Register Service Worker and check Notification permission safely
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const inAndroid = Boolean(window.AdzohoAndroid);
    if (inAndroid) {
      queueMicrotask(() => setIsAndroidApp(true));
    }
    if ('Notification' in window) {
      queueMicrotask(() => setPermission(window.Notification.permission));
    }
    if ('serviceWorker' in navigator && !inAndroid) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  // Sync mobile device push token whenever running inside native Adzoho Android APK
  useEffect(() => {
    if (typeof window === 'undefined' || !window.AdzohoAndroid?.onSessionReady) {
      return;
    }
    let cancelled = false;
    fetch('/api/mobile/session', { method: 'POST' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.token) return;
        window.AdzohoAndroid?.onSessionReady?.(
          data.token,
          data.displayName ?? '',
          data.role ?? role,
          data.serverTime ?? new Date().toISOString()
        );
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [role]);

  const showOsNotification = useCallback(async (ev: NotificationEventDTO) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted') return;

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        if (reg) {
          await reg.showNotification(ev.title, {
            body: ev.body,
            icon: '/images/adzoho-logo@2x.png',
            tag: ev.id,
            data: { deepLink: ev.deepLink },
          });
          return;
        }
      }
      const n = new window.Notification(ev.title, {
        body: ev.body,
        icon: '/images/adzoho-logo@2x.png',
        tag: ev.id,
      });
      n.onclick = () => {
        window.focus();
        window.location.href = ev.deepLink;
      };
    } catch {
      // Ignore notification permission edge failures
    }
  }, []);

  // Web poll for incoming message & login notifications
  useEffect(() => {
    if (isAndroidApp) return;

    let cancelled = false;

    async function pollNotifications() {
      try {
        const res = await fetch(
          `/api/notifications?since=${encodeURIComponent(cursorRef.current)}`,
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          serverTime?: string;
          events?: NotificationEventDTO[];
        };
        if (data.serverTime) {
          cursorRef.current = data.serverTime;
        }
        const incoming = (data.events ?? []).filter(
          (ev) => !seenIdsRef.current.has(ev.id)
        );
        if (incoming.length === 0) return;

        for (const ev of incoming) {
          seenIdsRef.current.add(ev.id);
        }

        const relevant = incoming.filter((ev) => {
          if (ev.kind === 'login') return true;
          const activeInSameRoom =
            !document.hidden &&
            ev.groupId &&
            pathnameRef.current.includes(ev.groupId);
          return !activeInSameRoom;
        });

        if (relevant.length === 0) return;

        playSubtleChime();
        setToasts((prev) => [...prev.slice(-2), ...relevant].slice(-3));
        for (const ev of relevant) {
          void showOsNotification(ev);
        }
      } catch {
        // Ignore transient offline polls
      }
    }

    const timer = window.setInterval(() => {
      void pollNotifications();
    }, 8000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isAndroidApp, showOsNotification]);

  async function handleEnableAlerts() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const next = await window.Notification.requestPermission();
    setPermission(next);
  }

  return (
    <>
      {!isAndroidApp && permission !== 'unsupported' && (
        <div className="px-2 pb-1">
          {permission === 'granted' ? (
            <div className="flex items-center gap-2 text-[11px] text-[#646870]">
              <Bell className="w-3.5 h-3.5 text-[#8a6216]" aria-hidden="true" />
              <span>Browser alerts active</span>
            </div>
          ) : permission === 'denied' ? (
            <div className="flex items-center gap-2 text-[11px] text-[#646870]">
              <BellOff className="w-3.5 h-3.5 text-[#646870]" aria-hidden="true" />
              <span>Browser alerts blocked</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleEnableAlerts()}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md border border-[#e5e5e3] bg-[#ffffff] text-xs text-[#141923] hover:border-[#8a6216] transition-colors"
            >
              <Bell className="w-3.5 h-3.5 text-[#8a6216]" aria-hidden="true" />
              <span>Enable push alerts</span>
            </button>
          )}
        </div>
      )}

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[min(22rem,calc(100vw-2rem))]"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="rounded-md border border-[#d2d1cd] border-l-[3px] border-l-[#8a6216] bg-[#ffffff] p-3 shadow-md flex items-start justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-[#141923] truncate">
                  {toast.title}
                </p>
                <p className="text-xs text-[#4b5059] line-clamp-2">
                  {toast.body}
                </p>
                <Link
                  href={toast.deepLink}
                  onClick={() =>
                    setToasts((prev) => prev.filter((item) => item.id !== toast.id))
                  }
                  className="inline-block text-[11px] font-medium text-[#8a6216] underline hover:text-[#141923] pt-0.5"
                >
                  Open
                </Link>
              </div>
              <button
                type="button"
                aria-label="Dismiss alert"
                onClick={() =>
                  setToasts((prev) => prev.filter((item) => item.id !== toast.id))
                }
                className="shrink-0 p-1 text-[#646870] hover:text-[#141923]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
