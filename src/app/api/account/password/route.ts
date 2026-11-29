import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { changePasswordSchema } from '@/lib/security/validation';
import { checkRateLimit } from '@/lib/security/rate-limit';
import {
  createServerSupabaseClient,
  createServiceSupabaseClient,
} from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function POST(request: Request) {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `pwd-change:${auth.ctx.userId}`,
    limit: 5,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many password change attempts. Try again later.' },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid password input.' },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    return NextResponse.json({ error: 'Session unavailable.' }, { status: 401 });
  }

  // Verify current password before permitting update
  const { error: verifyErr } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: parsed.data.currentPassword,
  });

  if (verifyErr) {
    return NextResponse.json(
      { error: 'Current password is incorrect.' },
      { status: 403 }
    );
  }

  const service = createServiceSupabaseClient();
  const { error: updateErr } = await service.auth.admin.updateUserById(
    auth.ctx.userId,
    { password: parsed.data.newPassword }
  );

  if (updateErr) {
    return NextResponse.json(
      { error: 'Could not update password.' },
      { status: 500 }
    );
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'password.changed',
    targetType: 'profile',
    targetId: auth.ctx.userId,
  });

  return NextResponse.json({ ok: true });
}
