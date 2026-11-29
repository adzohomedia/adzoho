import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { listAdminInvites } from '@/lib/data/queries';
import { createInviteSchema } from '@/lib/security/validation';
import {
  encryptText,
  generateInviteToken,
  hmacEmail,
  normalizeEmail,
} from '@/lib/security/crypto';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';
import { sendInviteEmail } from '@/lib/email/notifier';

export async function GET() {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const invites = await listAdminInvites();
  return NextResponse.json({ invites });
}

export async function POST(request: Request) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = createInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid invite input.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();
  const { rawToken, tokenHash } = generateInviteToken();

  const normalizedEmail = parsed.data.email
    ? normalizeEmail(parsed.data.email)
    : null;

  if (normalizedEmail) {
    const emailHash = hmacEmail(normalizedEmail);
    const { data: existingUser } = await service
      .from('private_user_contacts')
      .select('user_id')
      .eq('email_hmac', emailHash)
      .maybeSingle();

    if (existingUser) {
      return NextResponse.json(
        {
          error:
            'A user with that email already exists. Add them directly to the group from Group Members instead.',
        },
        { status: 409 }
      );
    }
  }

  let groupName: string | null = null;
  const groupId = parsed.data.groupId || null;
  if (groupId) {
    const { data: grp } = await service
      .from('groups')
      .select('id, name')
      .eq('id', groupId)
      .maybeSingle();
    if (!grp) {
      return NextResponse.json({ error: 'Selected group not found.' }, { status: 404 });
    }
    groupName = grp.name as string;
  }

  const expiresAt = new Date(
    Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: invite, error } = await service
    .from('invitations')
    .insert({
      token_hash: tokenHash,
      role: parsed.data.role,
      group_id: groupId,
      display_name: parsed.data.displayName,
      name_locked: parsed.data.nameLocked,
      encrypted_email: normalizedEmail ? encryptText(normalizedEmail) : null,
      email_hmac: normalizedEmail ? hmacEmail(normalizedEmail) : null,
      require_email_match: parsed.data.requireEmailMatch,
      expires_at: expiresAt,
      created_by: auth.ctx.userId,
    })
    .select('id, role, display_name, name_locked, require_email_match, group_id, expires_at, created_at')
    .single();

  if (error || !invite) {
    return NextResponse.json({ error: 'Could not create invitation.' }, { status: 500 });
  }

  const requestOrigin = new URL(request.url).origin;
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');
  const baseUrl = configuredOrigin || requestOrigin;
  const inviteUrl = `${baseUrl}/invite/${rawToken}`;

  let emailStatus: { sent: boolean; reason?: string } = {
    sent: false,
    reason: 'Copy link mode selected',
  };

  if (parsed.data.sendEmail && normalizedEmail) {
    emailStatus = await sendInviteEmail({
      recipientEmail: normalizedEmail,
      displayName: parsed.data.displayName,
      role: parsed.data.role,
      inviteUrl,
      groupName,
    });
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'invite.created',
    targetType: 'invitation',
    targetId: invite.id as string,
    metadata: {
      role: invite.role,
      displayName: invite.display_name,
      groupId,
      requireEmailMatch: invite.require_email_match,
      emailDispatched: emailStatus.sent,
    },
  });

  return NextResponse.json(
    {
      invite,
      inviteUrl,
      emailStatus,
    },
    { status: 201 }
  );
}
