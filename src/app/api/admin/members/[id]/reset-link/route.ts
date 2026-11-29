import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { isUuid } from '@/lib/security/validation';
import { generatePasswordResetToken } from '@/lib/security/crypto';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id: targetUserId } = await context.params;
  if (!isUuid(targetUserId)) {
    return NextResponse.json({ error: 'Invalid member ID.' }, { status: 400 });
  }

  const service = createServiceSupabaseClient();
  const { data: target } = await service
    .from('profiles')
    .select('id, role, status, display_name')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!target) {
    return NextResponse.json({ error: 'Member not found.' }, { status: 404 });
  }
  if (target.role === 'admin') {
    return NextResponse.json(
      { error: 'Use Account & password settings to change the admin password.' },
      { status: 400 }
    );
  }
  if (target.status !== 'active') {
    return NextResponse.json(
      { error: 'Restore this suspended member before issuing a reset link.' },
      { status: 400 }
    );
  }

  // Invalidate any older pending reset links for this user
  await service
    .from('password_reset_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('user_id', targetUserId)
    .is('used_at', null);

  const { rawToken, tokenHash } = generatePasswordResetToken();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const { error } = await service.from('password_reset_tokens').insert({
    user_id: targetUserId,
    token_hash: tokenHash,
    expires_at: expiresAt,
    created_by: auth.ctx.userId,
  });

  if (error) {
    return NextResponse.json(
      { error: 'Could not generate reset token.' },
      { status: 500 }
    );
  }

  const requestOrigin = new URL(request.url).origin;
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');
  const baseUrl = configuredOrigin || requestOrigin;
  const resetUrl = `${baseUrl}/reset-password/${rawToken}`;

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'password.reset_created',
    targetType: 'profile',
    targetId: targetUserId,
    metadata: { displayName: target.display_name },
  });

  return NextResponse.json({ resetUrl, expiresAt }, { status: 201 });
}
