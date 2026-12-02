import 'server-only';
import { after } from 'next/server';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { decryptText, hashInviteToken } from '@/lib/security/crypto';
import {
  toPublicMemberDTO,
  toThreadMessagesDTO,
  type RawAttachmentRow,
  type RawMessageRow,
  type RawProfileRow,
} from '@/lib/data/dto';
import type {
  AdminDigestSummary,
  AdminInviteDTO,
  AdminMemberDTO,
  AuditLogDTO,
  CrossGroupTicketDTO,
  GroupSummaryDTO,
  PublicMemberDTO,
  ReadReceiptDTO,
  ThreadMessageDTO,
  TicketDTO,
  UserRole,
} from '@/lib/data/types';

function safeDecrypt(ciphertext: string): string {
  try {
    return decryptText(ciphertext);
  } catch {
    return '[Unable to decrypt content]';
  }
}

function runAfterResponse(fn: () => Promise<unknown>): void {
  try {
    after(async () => {
      try {
        await fn();
      } catch {
        // Ignore background failure so user response is never blocked
      }
    });
  } catch {
    // Outside Next.js request scope (e.g., unit tests)
    void Promise.resolve(fn()).catch(() => {});
  }
}

export async function hasAnyAdmin(): Promise<boolean> {
  const service = createServiceSupabaseClient();
  const { count } = await service
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'admin');
  return (count ?? 0) > 0;
}

export async function listGroupsForUser(params: {
  userId: string;
  role: UserRole;
  includeArchived?: boolean;
}): Promise<GroupSummaryDTO[]> {
  const service = createServiceSupabaseClient();

  let groupIdsFilter: string[] | null = null;
  if (params.role !== 'admin') {
    const { data: memberships } = await service
      .from('group_members')
      .select('group_id')
      .eq('user_id', params.userId);
    groupIdsFilter = (memberships ?? []).map((m) => m.group_id as string);
    if (groupIdsFilter.length === 0) return [];
  }

  let groupQuery = service
    .from('groups')
    .select('id, name, project_code, description, relay_address, sla_hours, archived, created_at, updated_at')
    .order('updated_at', { ascending: false });

  if (groupIdsFilter) {
    groupQuery = groupQuery.in('id', groupIdsFilter);
  }
  if (!params.includeArchived && params.role !== 'admin') {
    groupQuery = groupQuery.eq('archived', false);
  }

  const { data: groups } = await groupQuery;
  if (!groups || groups.length === 0) return [];

  const groupIds = groups.map((g) => g.id as string);

  const [membersRes, ticketsRes, messagesRes, readRes] = await Promise.all([
    service
      .from('group_members')
      .select('group_id, user_id')
      .in('group_id', groupIds),
    service
      .from('tickets')
      .select('id, group_id, status')
      .in('group_id', groupIds),
    service
      .from('messages')
      .select('id, group_id, sender_id, encrypted_content, is_internal, redacted, created_at')
      .in('group_id', groupIds)
      .order('created_at', { ascending: false })
      .limit(Math.max(groupIds.length * 40, 250)),
    service
      .from('group_read_state')
      .select('group_id, last_read_at')
      .eq('user_id', params.userId)
      .in('group_id', groupIds),
  ]);

  const senderIds = Array.from(
    new Set((messagesRes.data ?? []).map((m) => m.sender_id as string))
  );
  const senderProfileMap = new Map<string, { role: UserRole; displayName: string }>();
  if (senderIds.length > 0) {
    const { data: senderProfiles } = await service
      .from('profiles')
      .select('id, role, display_name')
      .in('id', senderIds);
    for (const p of senderProfiles ?? []) {
      senderProfileMap.set(p.id as string, {
        role: p.role as UserRole,
        displayName: (p.display_name as string) ?? 'Member',
      });
    }
  }

  const readByGroup = new Map<string, number>();
  for (const r of readRes.data ?? []) {
    readByGroup.set(r.group_id as string, new Date(r.last_read_at as string).getTime());
  }

  const nowMs = Date.now();

  return groups.map((g) => {
    const gid = g.id as string;
    const memberCount = (membersRes.data ?? []).filter((m) => m.group_id === gid).length;
    const openTicketsCount = (ticketsRes.data ?? []).filter(
      (t) => t.group_id === gid && t.status !== 'resolved'
    ).length;

    const allowInternal = params.role === 'admin' || params.role === 'employee';
    const groupMsgs = (messagesRes.data ?? []).filter(
      (m) => m.group_id === gid && (allowInternal || !m.is_internal)
    );

    const lastReadMs = readByGroup.get(gid) ?? 0;
    const unreadCount = groupMsgs.filter(
      (m) =>
        m.sender_id !== params.userId &&
        new Date(m.created_at as string).getTime() > lastReadMs
    ).length;

    const latestMsg = groupMsgs[0];
    const lastActivityAt = (latestMsg?.created_at as string | undefined) ?? (g.updated_at as string);

    let lastMessagePreview: string | null = null;
    let lastMessageSenderName: string | null = null;
    if (latestMsg) {
      const senderInfo = senderProfileMap.get(latestMsg.sender_id as string);
      lastMessageSenderName =
        latestMsg.sender_id === params.userId
          ? 'You'
          : (senderInfo?.displayName ?? 'Member');

      if (latestMsg.redacted) {
        lastMessagePreview = 'Message redacted';
      } else {
        const plain = safeDecrypt(latestMsg.encrypted_content as string).replace(/\s+/g, ' ').trim();
        lastMessagePreview = plain
          ? plain.length > 72
            ? `${plain.slice(0, 72)}…`
            : plain
          : 'Media attachment';
      }
    }

    // Check SLA: find latest public message in this group
    const latestPublic = groupMsgs.find((m) => !m.is_internal);
    let awaitingReplySince: string | null = null;
    let slaBreached = false;
    if (
      latestPublic &&
      senderProfileMap.get(latestPublic.sender_id as string)?.role === 'client'
    ) {
      awaitingReplySince = latestPublic.created_at as string;
      const elapsedHours =
        (nowMs - new Date(awaitingReplySince).getTime()) / (1000 * 60 * 60);
      slaBreached = !g.archived && elapsedHours > Number(g.sla_hours ?? 24);
    }

    return {
      id: gid,
      name: g.name as string,
      projectCode: g.project_code as string,
      description: (g.description as string) ?? '',
      slaHours: Number(g.sla_hours ?? 24),
      archived: Boolean(g.archived),
      memberCount,
      openTicketsCount,
      unreadCount,
      lastActivityAt,
      lastMessagePreview,
      lastMessageSenderName,
      awaitingReplySince,
      slaBreached,
      ...(params.role === 'admin'
        ? { relayAddress: (g.relay_address as string | null) ?? null }
        : {}),
    };
  });
}

export async function getGroupWorkspaceData(params: {
  groupId: string;
  viewerRole: UserRole;
  viewerId: string;
}): Promise<{
  group: GroupSummaryDTO | null;
  members: PublicMemberDTO[];
  tickets: TicketDTO[];
  messages: ThreadMessageDTO[];
  readReceipts: ReadReceiptDTO[];
}> {
  const service = createServiceSupabaseClient();

  const [
    groupRes,
    memberRowsRes,
    msgRowsRes,
    ticketRowsRes,
    attRowsRes,
    readRowsRes,
  ] = await Promise.all([
    service
      .from('groups')
      .select('id, name, project_code, description, relay_address, sla_hours, archived, updated_at')
      .eq('id', params.groupId)
      .maybeSingle(),
    service
      .from('group_members')
      .select('user_id')
      .eq('group_id', params.groupId),
    service
      .from('messages')
      .select(
        'id, group_id, ticket_id, sender_id, encrypted_content, is_internal, source, redacted, read_by_admin, created_at'
      )
      .eq('group_id', params.groupId)
      .order('created_at', { ascending: true }),
    service
      .from('tickets')
      .select(
        'id, group_id, raised_by, title, status, priority, assigned_to, created_at, updated_at, resolved_at'
      )
      .eq('group_id', params.groupId)
      .order('updated_at', { ascending: false }),
    service
      .from('attachments')
      .select('id, message_id, filename, mime_type, size_bytes, is_internal')
      .eq('group_id', params.groupId),
    params.viewerRole === 'admin'
      ? service
          .from('group_read_state')
          .select('user_id, last_read_at')
          .eq('group_id', params.groupId)
          .order('last_read_at', { ascending: false })
      : Promise.resolve({ data: [] as Array<{ user_id: string; last_read_at: string }> }),
  ]);

  const group = groupRes.data;
  if (!group) {
    return { group: null, members: [], tickets: [], messages: [], readReceipts: [] };
  }

  const memberIds = (memberRowsRes.data ?? []).map((m) => m.user_id as string);
  const rawMsgs = msgRowsRes.data ?? [];
  const rawTickets = ticketRowsRes.data ?? [];

  const allProfileIds = Array.from(
    new Set([
      ...memberIds,
      ...rawMsgs.map((m) => m.sender_id as string),
      ...rawTickets.map((t) => t.raised_by as string),
      ...rawTickets
        .map((t) => t.assigned_to as string | null)
        .filter((id): id is string => Boolean(id)),
    ])
  );

  const profilesById = new Map<string, PublicMemberDTO>();
  if (allProfileIds.length > 0) {
    const { data: profileRows } = await service
      .from('profiles')
      .select('id, display_name, role, status')
      .in('id', allProfileIds);

    for (const row of (profileRows ?? []) as RawProfileRow[]) {
      profilesById.set(row.id, toPublicMemberDTO(row));
    }
  }

  const members: PublicMemberDTO[] = memberIds
    .map((id) => profilesById.get(id))
    .filter((m): m is PublicMemberDTO => Boolean(m));

  const attachmentsByMessageId = new Map<string, RawAttachmentRow[]>();
  for (const att of (attRowsRes.data ?? []) as RawAttachmentRow[]) {
    if (!att.message_id) continue;
    const list = attachmentsByMessageId.get(att.message_id) ?? [];
    list.push(att);
    attachmentsByMessageId.set(att.message_id, list);
  }

  const decryptedMessages: RawMessageRow[] = rawMsgs.map((m) => ({
    id: m.id as string,
    group_id: m.group_id as string,
    ticket_id: (m.ticket_id as string | null) ?? null,
    sender_id: m.sender_id as string,
    content_plaintext: m.redacted ? '' : safeDecrypt(m.encrypted_content as string),
    is_internal: Boolean(m.is_internal),
    source: (m.source as 'web' | 'email_relay') ?? 'web',
    redacted: Boolean(m.redacted),
    read_by_admin: Boolean(m.read_by_admin),
    created_at: m.created_at as string,
  }));

  const messages = toThreadMessagesDTO({
    viewerRole: params.viewerRole,
    messages: decryptedMessages,
    profilesById,
    attachmentsByMessageId,
  });

  const tickets: TicketDTO[] = rawTickets.map((t) => ({
    id: t.id as string,
    groupId: t.group_id as string,
    title: t.title as string,
    status: t.status as TicketDTO['status'],
    priority: t.priority as TicketDTO['priority'],
    raisedById: t.raised_by as string,
    raisedByName: profilesById.get(t.raised_by as string)?.displayName ?? 'Member',
    assignedToId: (t.assigned_to as string | null) ?? null,
    assignedToName: t.assigned_to
      ? profilesById.get(t.assigned_to as string)?.displayName ?? 'Team'
      : null,
    createdAt: t.created_at as string,
    updatedAt: t.updated_at as string,
    resolvedAt: (t.resolved_at as string | null) ?? null,
  }));

  const readReceipts: ReadReceiptDTO[] =
    params.viewerRole === 'admin'
      ? (readRowsRes.data ?? [])
          .map((row): ReadReceiptDTO | null => {
            const profile = profilesById.get(row.user_id as string);
            if (!profile || profile.role === 'admin') return null;
            return {
              userId: row.user_id as string,
              displayName: profile.displayName,
              role: profile.role,
              lastReadAt: row.last_read_at as string,
            };
          })
          .filter((r): r is ReadReceiptDTO => r !== null)
      : [];

  // Mark read state asynchronously after response begins streaming so thread loads without write latency
  if (params.viewerRole === 'admin' || memberIds.includes(params.viewerId)) {
    runAfterResponse(async () => {
      const writes: Array<PromiseLike<unknown>> = [
        service.from('group_read_state').upsert(
          {
            group_id: params.groupId,
            user_id: params.viewerId,
            last_read_at: new Date().toISOString(),
          },
          { onConflict: 'group_id,user_id' }
        ),
      ];
      if (
        params.viewerRole === 'admin' &&
        rawMsgs.some((m) => !m.read_by_admin)
      ) {
        writes.push(
          service
            .from('messages')
            .update({ read_by_admin: true })
            .eq('group_id', params.groupId)
            .eq('read_by_admin', false)
        );
      }
      await Promise.all(writes);
    });
  }

  const publicMsgs = messages.filter((m) => !m.isInternal);
  const lastPublic = publicMsgs[publicMsgs.length - 1];
  const awaitingReplySince =
    lastPublic && lastPublic.senderRole === 'client' ? lastPublic.createdAt : null;
  const slaBreached =
    Boolean(awaitingReplySince) &&
    !group.archived &&
    (Date.now() - new Date(awaitingReplySince!).getTime()) / (1000 * 60 * 60) >
      Number(group.sla_hours ?? 24);

  return {
    group: {
      id: group.id as string,
      name: group.name as string,
      projectCode: group.project_code as string,
      description: (group.description as string) ?? '',
      slaHours: Number(group.sla_hours ?? 24),
      archived: Boolean(group.archived),
      memberCount: members.length,
      openTicketsCount: tickets.filter((t) => t.status !== 'resolved').length,
      unreadCount: 0,
      lastActivityAt:
        messages[messages.length - 1]?.createdAt ?? (group.updated_at as string),
      awaitingReplySince,
      slaBreached,
      ...(params.viewerRole === 'admin'
        ? { relayAddress: (group.relay_address as string | null) ?? null }
        : {}),
    },
    members,
    tickets,
    messages,
    readReceipts,
  };
}

export async function listAdminMembers(options?: {
  includeGroups?: boolean;
}): Promise<AdminMemberDTO[]> {
  const includeGroups = options?.includeGroups ?? true;
  const service = createServiceSupabaseClient();

  const [profilesRes, contactsRes, membershipsRes, groupsRes] = await Promise.all([
    service
      .from('profiles')
      .select('id, display_name, role, status, name_locked, created_at')
      .order('created_at', { ascending: false }),
    service.from('private_user_contacts').select('user_id, encrypted_email'),
    includeGroups
      ? service.from('group_members').select('user_id, group_id')
      : Promise.resolve({ data: [] as Array<{ user_id: string; group_id: string }> }),
    includeGroups
      ? service.from('groups').select('id, name')
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
  ]);

  const emailByUserId = new Map<string, string>();
  for (const c of contactsRes.data ?? []) {
    emailByUserId.set(
      c.user_id as string,
      safeDecrypt(c.encrypted_email as string)
    );
  }

  const groupNameById = new Map<string, string>();
  for (const g of groupsRes.data ?? []) {
    groupNameById.set(g.id as string, g.name as string);
  }

  const groupsByUser = new Map<string, Array<{ id: string; name: string }>>();
  for (const m of membershipsRes.data ?? []) {
    const uid = m.user_id as string;
    const gid = m.group_id as string;
    const gname = groupNameById.get(gid);
    if (!gname) continue;
    const list = groupsByUser.get(uid) ?? [];
    list.push({ id: gid, name: gname });
    groupsByUser.set(uid, list);
  }

  return (profilesRes.data ?? []).map((p) => {
    const userGroups = groupsByUser.get(p.id as string) ?? [];
    return {
      id: p.id as string,
      displayName: p.display_name as string,
      role: p.role as UserRole,
      status: p.status as AdminMemberDTO['status'],
      nameLocked: Boolean(p.name_locked),
      realEmail: emailByUserId.get(p.id as string) ?? '[Hidden / Not stored]',
      groupCount: userGroups.length,
      groups: userGroups,
      createdAt: p.created_at as string,
    };
  });
}

export async function buildAdminDigestData(): Promise<{
  adminUserId: string | null;
  adminEmail: string | null;
  digest: AdminDigestSummary;
}> {
  const service = createServiceSupabaseClient();

  const { data: adminProfile } = await service
    .from('profiles')
    .select('id')
    .eq('role', 'admin')
    .eq('status', 'active')
    .maybeSingle();

  let adminEmail: string | null = null;
  if (adminProfile) {
    const { data: contact } = await service
      .from('private_user_contacts')
      .select('encrypted_email')
      .eq('user_id', adminProfile.id)
      .maybeSingle();
    if (contact?.encrypted_email) {
      adminEmail = safeDecrypt(contact.encrypted_email as string);
    }
  }

  const [groups, unreadRes] = await Promise.all([
    adminProfile
      ? listGroupsForUser({
          userId: adminProfile.id as string,
          role: 'admin',
          includeArchived: false,
        })
      : Promise.resolve([]),
    service
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('read_by_admin', false),
  ]);

  const slaBreachedGroups = groups
    .filter((g) => g.slaBreached && g.awaitingReplySince)
    .map((g) => ({
      id: g.id,
      name: g.name,
      slaHours: g.slaHours,
      awaitingReplySince: g.awaitingReplySince!,
    }));

  const openTicketCount = groups.reduce((acc, g) => acc + g.openTicketsCount, 0);

  return {
    adminUserId: (adminProfile?.id as string | undefined) ?? null,
    adminEmail,
    digest: {
      generatedAt: new Date().toISOString(),
      activeGroupCount: groups.length,
      openTicketCount,
      slaBreachedGroups,
      unreadByAdminCount: unreadRes.count ?? 0,
    },
  };
}

export async function listAdminInvites(): Promise<AdminInviteDTO[]> {
  const service = createServiceSupabaseClient();

  const [invitesRes, groupsRes] = await Promise.all([
    service
      .from('invitations')
      .select(
        'id, role, group_id, display_name, name_locked, encrypted_email, require_email_match, expires_at, used_at, revoked_at, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(100),
    service.from('groups').select('id, name'),
  ]);

  const groupNames = new Map<string, string>();
  for (const g of groupsRes.data ?? []) {
    groupNames.set(g.id as string, g.name as string);
  }

  const nowMs = Date.now();
  return (invitesRes.data ?? []).map((inv) => ({
    id: inv.id as string,
    role: inv.role as 'employee' | 'client',
    displayName: inv.display_name as string,
    nameLocked: Boolean(inv.name_locked),
    requireEmailMatch: Boolean(inv.require_email_match),
    realEmail: inv.encrypted_email ? safeDecrypt(inv.encrypted_email as string) : null,
    groupId: (inv.group_id as string | null) ?? null,
    groupName: inv.group_id
      ? groupNames.get(inv.group_id as string) ?? null
      : null,
    expiresAt: inv.expires_at as string,
    isExpired: new Date(inv.expires_at as string).getTime() <= nowMs,
    usedAt: (inv.used_at as string | null) ?? null,
    revokedAt: (inv.revoked_at as string | null) ?? null,
    createdAt: inv.created_at as string,
  }));
}

export async function inspectInviteForPage(token: string): Promise<
  | {
      ok: true;
      role: 'employee' | 'client';
      displayName: string;
      nameLocked: boolean;
      requireEmailMatch: boolean;
      groupName: string | null;
    }
  | { ok: false; invalidReason: string }
> {
  const service = createServiceSupabaseClient();
  const tokenHash = hashInviteToken(token);

  const { data: invite } = await service
    .from('invitations')
    .select(
      'role, group_id, display_name, name_locked, require_email_match, expires_at, used_at, revoked_at'
    )
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!invite) {
    return { ok: false, invalidReason: 'This invitation link does not exist.' };
  }
  if (invite.revoked_at) {
    return {
      ok: false,
      invalidReason: 'This invitation was revoked by the administrator.',
    };
  }
  if (invite.used_at) {
    return {
      ok: false,
      invalidReason: 'This invitation has already been claimed.',
    };
  }
  if (new Date(invite.expires_at as string).getTime() <= Date.now()) {
    return { ok: false, invalidReason: 'This invitation link has expired.' };
  }

  let groupName: string | null = null;
  if (invite.group_id) {
    const { data: grp } = await service
      .from('groups')
      .select('name')
      .eq('id', invite.group_id)
      .maybeSingle();
    groupName = (grp?.name as string | undefined) ?? null;
  }

  return {
    ok: true,
    role: invite.role as 'employee' | 'client',
    displayName: invite.display_name as string,
    nameLocked: Boolean(invite.name_locked),
    requireEmailMatch: Boolean(invite.require_email_match),
    groupName,
  };
}

export async function listAuditLogs(limit = 100): Promise<AuditLogDTO[]> {
  const service = createServiceSupabaseClient();

  const { data: logs } = await service
    .from('audit_log')
    .select('id, actor_id, action, target_type, target_id, metadata, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);

  const actorIds = Array.from(
    new Set(
      (logs ?? [])
        .map((l) => l.actor_id as string | null)
        .filter((id): id is string => Boolean(id))
    )
  );

  const actors = new Map<string, { displayName: string; role: UserRole }>();
  if (actorIds.length > 0) {
    const { data: profiles } = await service
      .from('profiles')
      .select('id, display_name, role')
      .in('id', actorIds);
    for (const p of profiles ?? []) {
      actors.set(p.id as string, {
        displayName: p.display_name as string,
        role: p.role as UserRole,
      });
    }
  }

  return (logs ?? []).map((l) => {
    const actor = l.actor_id ? actors.get(l.actor_id as string) : undefined;
    return {
      id: l.id as string,
      actorDisplayName: actor?.displayName ?? 'System',
      actorRole: actor?.role ?? null,
      action: l.action as string,
      targetType: l.target_type as string,
      targetId: (l.target_id as string | null) ?? null,
      metadata: (l.metadata as Record<string, unknown>) ?? {},
      createdAt: l.created_at as string,
    };
  });
}

export async function listIssuesForUser(params: {
  userId: string;
  role: UserRole;
}): Promise<CrossGroupTicketDTO[]> {
  const service = createServiceSupabaseClient();

  let allowedGroupIds: string[] | null = null;
  if (params.role !== 'admin') {
    const { data: memberships } = await service
      .from('group_members')
      .select('group_id')
      .eq('user_id', params.userId);
    allowedGroupIds = (memberships ?? []).map((m) => m.group_id as string);
    if (allowedGroupIds.length === 0) return [];
  }

  let groupsQuery = service
    .from('groups')
    .select('id, name, project_code, archived');
  if (allowedGroupIds) {
    groupsQuery = groupsQuery.in('id', allowedGroupIds);
  }
  if (params.role !== 'admin') {
    groupsQuery = groupsQuery.eq('archived', false);
  }

  const { data: groups } = await groupsQuery;
  if (!groups || groups.length === 0) return [];

  const groupMap = new Map<string, { name: string; projectCode: string }>();
  for (const g of groups) {
    groupMap.set(g.id as string, {
      name: g.name as string,
      projectCode: g.project_code as string,
    });
  }

  const activeGroupIds = Array.from(groupMap.keys());
  const { data: rawTickets } = await service
    .from('tickets')
    .select(
      'id, group_id, raised_by, title, status, priority, assigned_to, created_at, updated_at, resolved_at'
    )
    .in('group_id', activeGroupIds)
    .order('updated_at', { ascending: false })
    .limit(200);

  if (!rawTickets || rawTickets.length === 0) return [];

  const profileIds = Array.from(
    new Set([
      ...rawTickets.map((t) => t.raised_by as string),
      ...rawTickets
        .map((t) => t.assigned_to as string | null)
        .filter((id): id is string => Boolean(id)),
    ])
  );

  const displayNames = new Map<string, string>();
  if (profileIds.length > 0) {
    const { data: profiles } = await service
      .from('profiles')
      .select('id, display_name')
      .in('id', profileIds);
    for (const p of profiles ?? []) {
      displayNames.set(p.id as string, p.display_name as string);
    }
  }

  return rawTickets.map((t) => {
    const grp = groupMap.get(t.group_id as string);
    return {
      id: t.id as string,
      groupId: t.group_id as string,
      groupName: grp?.name ?? 'Project',
      projectCode: grp?.projectCode ?? '',
      title: t.title as string,
      status: t.status as TicketDTO['status'],
      priority: t.priority as TicketDTO['priority'],
      raisedById: t.raised_by as string,
      raisedByName: displayNames.get(t.raised_by as string) ?? 'Member',
      assignedToId: (t.assigned_to as string | null) ?? null,
      assignedToName: t.assigned_to
        ? displayNames.get(t.assigned_to as string) ?? 'Team'
        : null,
      createdAt: t.created_at as string,
      updatedAt: t.updated_at as string,
      resolvedAt: (t.resolved_at as string | null) ?? null,
    };
  });
}
