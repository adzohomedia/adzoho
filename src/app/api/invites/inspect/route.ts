import { NextResponse } from 'next/server';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { hashInviteToken } from '@/lib/security/crypto';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { isServerConfigured } from '@/lib/security/env';

export async function GET(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json({ valid: false, error: 'Server not configured.' }, { status: 503 });
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `invite-inspect:${ip}`,
    limit: 30,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json({ valid: false, error: 'Too many requests.' }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token')?.trim() ?? '';
  if (token.length < 20) {
    return NextResponse.json({ valid: false, error: 'Invalid invite link.' }, { status: 400 });
  }

  const service = createServiceSupabaseClient();
  const tokenHash = hashInviteToken(token);

  const { data: invite } = await service
    .from('invitations')
    .select(
      'id, role, group_id, display_name, name_locked, require_email_match, expires_at, used_at, revoked_at'
    )
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!invite) {
    return NextResponse.json({ valid: false, error: 'Invitation not found.' }, { status: 404 });
  }

  if (invite.revoked_at) {
    return NextResponse.json({ valid: false, error: 'This invitation was revoked.' }, { status: 410 });
  }
  if (invite.used_at) {
    return NextResponse.json({ valid: false, error: 'This invitation has already been used.' }, { status: 410 });
  }
  if (new Date(invite.expires_at as string).getTime() <= Date.now()) {
    return NextResponse.json({ valid: false, error: 'This invitation has expired.' }, { status: 410 });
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

  // Never return the invitee's real email here!
  return NextResponse.json({
    valid: true,
    role: invite.role,
    displayName: invite.display_name,
    nameLocked: Boolean(invite.name_locked),
    requireEmailMatch: Boolean(invite.require_email_match),
    groupName,
    expiresAt: invite.expires_at,
  });
}
