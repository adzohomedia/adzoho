import 'server-only';
import { cache } from 'react';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { isServerConfigured } from '@/lib/security/env';

export interface AdminNavCounts {
  activeGroups: number;
  openIssues: number;
  pendingInvites: number;
}

export interface EmployeeNavCounts {
  assignedGroups: number;
  openIssues: number;
}

export const getAdminNavCounts = cache(async (): Promise<AdminNavCounts> => {
  if (!isServerConfigured()) {
    return { activeGroups: 0, openIssues: 0, pendingInvites: 0 };
  }

  const service = createServiceSupabaseClient();
  const nowIso = new Date().toISOString();

  const [groupsRes, ticketsRes, invitesRes] = await Promise.all([
    service
      .from('groups')
      .select('id', { count: 'exact', head: true })
      .eq('archived', false),
    service
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .neq('status', 'resolved'),
    service
      .from('invitations')
      .select('id', { count: 'exact', head: true })
      .is('used_at', null)
      .is('revoked_at', null)
      .gt('expires_at', nowIso),
  ]);

  return {
    activeGroups: groupsRes.count ?? 0,
    openIssues: ticketsRes.count ?? 0,
    pendingInvites: invitesRes.count ?? 0,
  };
});

export const getEmployeeNavCounts = cache(
  async (userId: string, role: string): Promise<EmployeeNavCounts> => {
    if (!isServerConfigured()) {
      return { assignedGroups: 0, openIssues: 0 };
    }

    const service = createServiceSupabaseClient();

    if (role === 'admin') {
      const counts = await getAdminNavCounts();
      return {
        assignedGroups: counts.activeGroups,
        openIssues: counts.openIssues,
      };
    }

    const { data: memberships } = await service
      .from('group_members')
      .select('group_id')
      .eq('user_id', userId);

    const groupIds = (memberships ?? []).map((m) => m.group_id);
    if (groupIds.length === 0) {
      return { assignedGroups: 0, openIssues: 0 };
    }

    const [groupsRes, ticketsRes] = await Promise.all([
      service
        .from('groups')
        .select('id', { count: 'exact', head: true })
        .in('id', groupIds)
        .eq('archived', false),
      service
        .from('tickets')
        .select('id', { count: 'exact', head: true })
        .in('group_id', groupIds)
        .neq('status', 'resolved'),
    ]);

    return {
      assignedGroups: groupsRes.count ?? 0,
      openIssues: ticketsRes.count ?? 0,
    };
  }
);
