import 'server-only';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { decryptText } from '@/lib/security/crypto';
import type { UserRole } from '@/lib/data/types';

export interface NotificationEventDTO {
  id: string;
  kind: 'message' | 'login';
  title: string;
  body: string;
  deepLink: string;
  groupId?: string;
  createdAt: string;
}

const ROLE_LABEL: Record<UserRole, string> = {
  admin: 'Admin',
  employee: 'Team',
  client: 'Client',
};

function safePreview(ciphertext: string, redacted: boolean): string {
  if (redacted) return 'Message redacted';
  try {
    const plain = decryptText(ciphertext).replace(/\s+/g, ' ').trim();
    if (!plain) return 'Sent an attachment';
    return plain.length > 90 ? `${plain.slice(0, 90)}…` : plain;
  } catch {
    return 'Sent a new message';
  }
}

export function clampSinceIso(rawSince: string | null | undefined): string {
  const nowMs = Date.now();
  const minMs = nowMs - 24 * 60 * 60 * 1000;
  const fallbackMs = nowMs - 60 * 1000;
  if (!rawSince) {
    return new Date(fallbackMs).toISOString();
  }
  const parsedMs = new Date(rawSince).getTime();
  if (Number.isNaN(parsedMs)) {
    return new Date(fallbackMs).toISOString();
  }
  const clamped = Math.min(Math.max(parsedMs, minMs), nowMs);
  return new Date(clamped).toISOString();
}

export async function getNotificationFeedForUser(params: {
  userId: string;
  role: UserRole;
  sinceIso?: string | null;
}): Promise<{ serverTime: string; events: NotificationEventDTO[] }> {
  const service = createServiceSupabaseClient();
  const serverTime = new Date().toISOString();
  const since = clampSinceIso(params.sinceIso);

  let allowedGroupIds: string[] | null = null;
  if (params.role !== 'admin') {
    const { data: memberships } = await service
      .from('group_members')
      .select('group_id')
      .eq('user_id', params.userId);
    allowedGroupIds = (memberships ?? []).map((m) => m.group_id as string);
  }

  const shouldQueryMsgs =
    params.role === 'admin' || (allowedGroupIds !== null && allowedGroupIds.length > 0);

  let msgQuery = shouldQueryMsgs
    ? service
        .from('messages')
        .select('id, group_id, sender_id, encrypted_content, is_internal, redacted, created_at')
        .gt('created_at', since)
        .neq('sender_id', params.userId)
        .eq('redacted', false)
        .order('created_at', { ascending: true })
        .limit(20)
    : null;

  if (msgQuery && allowedGroupIds) {
    msgQuery = msgQuery.in('group_id', allowedGroupIds);
  }
  if (msgQuery && params.role === 'client') {
    msgQuery = msgQuery.eq('is_internal', false);
  }

  const [msgRes, loginRes] = await Promise.all([
    msgQuery ?? Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    params.role === 'admin'
      ? service
          .from('audit_log')
          .select('id, actor_id, action, metadata, created_at')
          .in('action', ['auth.login', 'auth.mfa_verified'])
          .gt('created_at', since)
          .order('created_at', { ascending: true })
          .limit(15)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const rawMsgs = msgRes.data ?? [];
  const rawLogins = loginRes.data ?? [];

  if (rawMsgs.length === 0 && rawLogins.length === 0) {
    return { serverTime, events: [] };
  }

  const msgGroupIds = Array.from(
    new Set(rawMsgs.map((m) => m.group_id as string).filter(Boolean))
  );
  const profileIds = Array.from(
    new Set([
      ...rawMsgs.map((m) => m.sender_id as string).filter(Boolean),
      ...rawLogins.map((l) => l.actor_id as string).filter(Boolean),
    ])
  );

  const [groupsRes, profilesRes] = await Promise.all([
    msgGroupIds.length > 0
      ? service
          .from('groups')
          .select('id, name, archived')
          .in('id', msgGroupIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    profileIds.length > 0
      ? service
          .from('profiles')
          .select('id, display_name, role')
          .in('id', profileIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const groupMap = new Map<string, { name: string; archived: boolean }>();
  for (const g of groupsRes.data ?? []) {
    groupMap.set(g.id as string, {
      name: (g.name as string) ?? 'Project group',
      archived: Boolean(g.archived),
    });
  }

  const profileMap = new Map<string, { displayName: string; role: UserRole }>();
  for (const p of profilesRes.data ?? []) {
    profileMap.set(p.id as string, {
      displayName: (p.display_name as string) ?? 'Member',
      role: (p.role as UserRole) ?? 'client',
    });
  }

  const basePath =
    params.role === 'admin'
      ? '/admin/groups'
      : params.role === 'employee'
        ? '/app/groups'
        : '/portal/groups';

  const events: NotificationEventDTO[] = [];

  for (const m of rawMsgs) {
    const gid = m.group_id as string;
    const grp = groupMap.get(gid);
    if (!grp) continue;
    if (params.role !== 'admin' && grp.archived) continue;
    if (params.role === 'client' && Boolean(m.is_internal)) continue;

    const sender = profileMap.get(m.sender_id as string);
    const senderName = sender?.displayName ?? 'Member';
    const preview = safePreview(
      m.encrypted_content as string,
      Boolean(m.redacted)
    );

    events.push({
      id: `msg:${m.id as string}`,
      kind: 'message',
      title: m.is_internal
        ? `Internal note · ${grp.name}`
        : `New message · ${grp.name}`,
      body: `${senderName}: ${preview}`,
      deepLink: `${basePath}/${gid}`,
      groupId: gid,
      createdAt: m.created_at as string,
    });
  }

  if (params.role === 'admin') {
    for (const l of rawLogins) {
      const actorId = l.actor_id as string | null;
      const actor = actorId ? profileMap.get(actorId) : undefined;
      const metaRole = (l.metadata as { role?: string } | null)?.role as
        | UserRole
        | undefined;
      const resolvedRole = actor?.role ?? metaRole ?? 'client';
      const actorName = actor?.displayName ?? 'Member';

      events.push({
        id: `login:${l.id as string}`,
        kind: 'login',
        title: 'Adzoho Login Alert',
        body: `${actorName} (${ROLE_LABEL[resolvedRole] ?? 'Member'}) signed in`,
        deepLink: '/admin/audit',
        createdAt: l.created_at as string,
      });
    }
  }

  events.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { serverTime, events };
}
