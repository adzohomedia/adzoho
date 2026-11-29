import { NextResponse } from 'next/server';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { resetPasswordSchema } from '@/lib/security/validation';
import {
  hashPasswordResetToken,
  hmacEmail,
  timingSafeEqualHex,
} from '@/lib/security/crypto';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { isServerConfigured } from '@/lib/security/env';
import { logAuditEvent } from '@/lib/security/audit';

export async function POST(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json({ error: 'Server not configured.' }, { status: 503 });
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `pwd-reset:${ip}`,
    limit: 10,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many password reset attempts. Try again later.' },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid reset input.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();
  const tokenHash = hashPasswordResetToken(parsed.data.token.trim());

  const { data: resetRow } = await service
    .from('password_reset_tokens')
    .select('id, user_id, expires_at, used_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!resetRow) {
    return NextResponse.json({ error: 'Reset link is invalid.' }, { status: 404 });
  }
  if (resetRow.used_at) {
    return NextResponse.json(
      { error: 'This reset link has already been used.' },
      { status: 410 }
    );
  }
  if (new Date(resetRow.expires_at as string).getTime() <= Date.now()) {
    return NextResponse.json(
      { error: 'This reset link has expired.' },
      { status: 410 }
    );
  }

  const { data: contact } = await service
    .from('private_user_contacts')
    .select('email_hmac')
    .eq('user_id', resetRow.user_id)
    .maybeSingle();

  const submittedEmailHmac = hmacEmail(parsed.data.email);
  if (
    !contact?.email_hmac ||
    !timingSafeEqualHex(submittedEmailHmac, contact.email_hmac as string)
  ) {
    return NextResponse.json(
      { error: 'This reset link does not match that email address.' },
      { status: 403 }
    );
  }

  // Atomically claim token before updating password
  const { data: claimed } = await service
    .from('password_reset_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('id', resetRow.id)
    .is('used_at', null)
    .select('id')
    .maybeSingle();

  if (!claimed) {
    return NextResponse.json(
      { error: 'This reset link has already been used.' },
      { status: 409 }
    );
  }

  const { error: updateErr } = await service.auth.admin.updateUserById(
    resetRow.user_id as string,
    { password: parsed.data.newPassword }
  );

  if (updateErr) {
    return NextResponse.json(
      { error: 'Could not update password.' },
      { status: 500 }
    );
  }

  await logAuditEvent(service, {
    actorId: resetRow.user_id as string,
    action: 'password.reset_completed',
    targetType: 'profile',
    targetId: resetRow.user_id as string,
  });

  return NextResponse.json({ ok: true });
}
