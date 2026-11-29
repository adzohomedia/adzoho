import { NextResponse } from 'next/server';
import {
  createServerSupabaseClient,
  createServiceSupabaseClient,
} from '@/lib/supabase/server';
import { acceptInviteSchema } from '@/lib/security/validation';
import {
  encryptText,
  hashInviteToken,
  hmacEmail,
  normalizeEmail,
  timingSafeEqualHex,
} from '@/lib/security/crypto';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { isServerConfigured } from '@/lib/security/env';
import { logAuditEvent } from '@/lib/security/audit';
import { getHomePathForRole } from '@/lib/data/auth';
import type { UserRole } from '@/lib/data/types';

export async function POST(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json(
      { error: 'Server environment variables are not configured.' },
      { status: 503 }
    );
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `invite-accept:${ip}`,
    limit: 10,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Wait a few minutes before retrying.' },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = acceptInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();
  const tokenHash = hashInviteToken(parsed.data.token.trim());

  const { data: invite } = await service
    .from('invitations')
    .select(
      'id, role, group_id, display_name, name_locked, email_hmac, require_email_match, expires_at, used_at, revoked_at, created_by'
    )
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!invite) {
    return NextResponse.json({ error: 'Invitation link is invalid.' }, { status: 404 });
  }
  if (invite.revoked_at) {
    return NextResponse.json({ error: 'This invitation was revoked.' }, { status: 410 });
  }
  if (invite.used_at) {
    return NextResponse.json({ error: 'This invitation has already been used.' }, { status: 410 });
  }
  if (new Date(invite.expires_at as string).getTime() <= Date.now()) {
    return NextResponse.json({ error: 'This invitation has expired.' }, { status: 410 });
  }

  const submittedEmail = normalizeEmail(parsed.data.email);
  const submittedEmailHmac = hmacEmail(submittedEmail);

  if (invite.require_email_match) {
    if (
      !invite.email_hmac ||
      !timingSafeEqualHex(submittedEmailHmac, invite.email_hmac as string)
    ) {
      return NextResponse.json(
        { error: 'This invitation is not valid for that email address.' },
        { status: 403 }
      );
    }
  }

  // Prevent duplicate account collision
  const { data: existingContact } = await service
    .from('private_user_contacts')
    .select('user_id')
    .eq('email_hmac', submittedEmailHmac)
    .maybeSingle();

  if (existingContact) {
    return NextResponse.json(
      { error: 'An account with this email already exists. Sign in instead.' },
      { status: 409 }
    );
  }

  const finalDisplayName = invite.name_locked
    ? (invite.display_name as string)
    : (parsed.data.displayName?.trim() || (invite.display_name as string));

  // Atomically claim the invite before provisioning auth user to prevent race conditions
  const claimedAt = new Date().toISOString();
  const { data: claimedInvite, error: claimErr } = await service
    .from('invitations')
    .update({ used_at: claimedAt })
    .eq('id', invite.id)
    .is('used_at', null)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();

  if (claimErr || !claimedInvite) {
    return NextResponse.json(
      { error: 'This invitation has already been claimed.' },
      { status: 409 }
    );
  }

  const { data: createdAuth, error: authErr } = await service.auth.admin.createUser({
    email: submittedEmail,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: {
      role: invite.role,
    },
  });

  if (authErr || !createdAuth.user) {
    await service
      .from('invitations')
      .update({ used_at: null })
      .eq('id', invite.id);
    return NextResponse.json(
      { error: authErr?.message ?? 'Could not create account.' },
      { status: 400 }
    );
  }

  const userId = createdAuth.user.id;

  const { error: profileErr } = await service.from('profiles').insert({
    id: userId,
    display_name: finalDisplayName,
    role: invite.role,
    status: 'active',
    name_locked: true,
  });

  if (profileErr) {
    await service.auth.admin.deleteUser(userId);
    await service
      .from('invitations')
      .update({ used_at: null })
      .eq('id', invite.id);
    return NextResponse.json(
      { error: 'Could not initialize member profile.' },
      { status: 500 }
    );
  }

  await service.from('private_user_contacts').insert({
    user_id: userId,
    encrypted_email: encryptText(submittedEmail),
    email_hmac: submittedEmailHmac,
  });

  await service
    .from('invitations')
    .update({ used_by: userId })
    .eq('id', invite.id);

  if (invite.group_id) {
    const { data: targetGroup } = await service
      .from('groups')
      .select('id')
      .eq('id', invite.group_id)
      .maybeSingle();

    if (targetGroup) {
      await service.from('group_members').upsert(
        {
          group_id: invite.group_id,
          user_id: userId,
          added_by: invite.created_by,
        },
        { onConflict: 'group_id,user_id' }
      );
    }
  }

  await logAuditEvent(service, {
    actorId: userId,
    action: 'invite.accepted',
    targetType: 'invitation',
    targetId: invite.id as string,
    metadata: {
      role: invite.role,
      displayName: finalDisplayName,
      groupId: invite.group_id ?? null,
    },
  });

  const supabase = await createServerSupabaseClient();
  await supabase.auth.signInWithPassword({
    email: submittedEmail,
    password: parsed.data.password,
  });

  return NextResponse.json(
    {
      ok: true,
      redirectTo: getHomePathForRole(invite.role as UserRole),
    },
    { status: 201 }
  );
}
