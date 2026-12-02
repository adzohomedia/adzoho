import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import {
  createServerSupabaseClient,
  createServiceSupabaseClient,
} from '@/lib/supabase/server';
import type { ProfileRecord, UserRole } from '@/lib/data/types';
import { getServerSecrets, isServerConfigured } from '@/lib/security/env';

export interface AuthenticatedContext {
  userId: string;
  profile: ProfileRecord;
}

export const getAuthenticatedContext = cache(
  async (): Promise<AuthenticatedContext | null> => {
    if (!isServerConfigured()) {
      return null;
    }

    const supabase = await createServerSupabaseClient();
    const hasAalFn = typeof supabase.auth.mfa?.getAuthenticatorAssuranceLevel === 'function';
    const [userRes, aalRes] = await Promise.all([
      supabase.auth.getUser(),
      hasAalFn
        ? supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        : Promise.resolve({ data: null }),
    ]);

    const {
      data: { user },
      error: authError,
    } = userRes;

    if (authError || !user) {
      return null;
    }

    // Fail closed if the account has a verified MFA factor and has not completed aal2 verification
    const aalData = aalRes.data;
    if (
      aalData &&
      aalData.nextLevel === 'aal2' &&
      aalData.currentLevel !== 'aal2'
    ) {
      return null;
    }

    const service = createServiceSupabaseClient();
    const { data: profile, error: profileError } = await service
      .from('profiles')
      .select('id, display_name, role, status, name_locked, created_at, updated_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !profile) {
      return null;
    }

    if (profile.status !== 'active') {
      return null;
    }

    // Enforce strict single-admin email pin if ADMIN_EMAIL is configured
    if (profile.role === 'admin') {
      const { adminEmail } = getServerSecrets();
      if (adminEmail && user.email?.trim().toLowerCase() !== adminEmail) {
        return null;
      }
    }

    return {
      userId: user.id,
      profile: profile as ProfileRecord,
    };
  }
);

export function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case 'admin':
      return '/admin';
    case 'employee':
      return '/app';
    case 'client':
      return '/portal';
  }
}

export async function requirePageUser(allowedRoles?: UserRole[]): Promise<AuthenticatedContext> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    redirect('/login');
  }
  if (allowedRoles && !allowedRoles.includes(ctx.profile.role)) {
    redirect(getHomePathForRole(ctx.profile.role));
  }
  return ctx;
}

export async function requireApiUser(
  allowedRoles?: UserRole[]
): Promise<{ ok: true; ctx: AuthenticatedContext } | { ok: false; status: number; error: string }> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }
  if (allowedRoles && !allowedRoles.includes(ctx.profile.role)) {
    return { ok: false, status: 403, error: 'Forbidden for your role.' };
  }
  return { ok: true, ctx };
}

export async function verifyGroupAccess(params: {
  userId: string;
  role: UserRole;
  groupId: string;
}): Promise<{ allowed: boolean; groupArchived?: boolean }> {
  const service = createServiceSupabaseClient();

  const { data: group, error: groupErr } = await service
    .from('groups')
    .select('id, archived')
    .eq('id', params.groupId)
    .maybeSingle();

  if (groupErr || !group) {
    return { allowed: false };
  }

  if (params.role === 'admin') {
    return { allowed: true, groupArchived: group.archived };
  }

  if (group.archived) {
    return { allowed: false, groupArchived: true };
  }

  const { data: membership } = await service
    .from('group_members')
    .select('group_id')
    .eq('group_id', params.groupId)
    .eq('user_id', params.userId)
    .maybeSingle();

  return {
    allowed: Boolean(membership),
    groupArchived: group.archived,
  };
}
