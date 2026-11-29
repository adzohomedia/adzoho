import { NextResponse } from 'next/server';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { setupAdminSchema } from '@/lib/security/validation';
import {
  encryptText,
  hmacEmail,
  normalizeEmail,
  timingSafeEqualHex,
} from '@/lib/security/crypto';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { getServerSecrets, isServerConfigured } from '@/lib/security/env';
import { logAuditEvent } from '@/lib/security/audit';
import crypto from 'node:crypto';

export async function POST(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json(
      { error: 'Server environment variables are not configured yet.' },
      { status: 503 }
    );
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `setup:${ip}`,
    limit: 5,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many setup attempts. Try again later.' },
      { status: 429 }
    );
  }

  const { adminSetupSecret, adminEmail } = getServerSecrets();
  if (!adminSetupSecret || adminSetupSecret.length < 12) {
    return NextResponse.json(
      { error: 'ADMIN_SETUP_SECRET must be configured on the server.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = setupAdminSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input.' },
      { status: 400 }
    );
  }

  const expectedHash = crypto
    .createHash('sha256')
    .update(adminSetupSecret, 'utf8')
    .digest('hex');
  const providedHash = crypto
    .createHash('sha256')
    .update(parsed.data.setupSecret, 'utf8')
    .digest('hex');

  if (!timingSafeEqualHex(expectedHash, providedHash)) {
    return NextResponse.json({ error: 'Invalid setup secret.' }, { status: 403 });
  }

  const email = normalizeEmail(parsed.data.email);
  if (adminEmail && email !== adminEmail) {
    return NextResponse.json(
      { error: 'Admin email does not match ADMIN_EMAIL configured on the server.' },
      { status: 403 }
    );
  }

  const service = createServiceSupabaseClient();

  const { count } = await service
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'admin');

  if ((count ?? 0) > 0) {
    return NextResponse.json(
      { error: 'Single admin is already initialized. Setup is permanently locked.' },
      { status: 409 }
    );
  }

  const { data: created, error: authErr } = await service.auth.admin.createUser({
    email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: {
      role: 'admin',
    },
  });

  if (authErr || !created.user) {
    return NextResponse.json(
      { error: authErr?.message ?? 'Could not create admin user.' },
      { status: 400 }
    );
  }

  const userId = created.user.id;

  const { error: profileErr } = await service.from('profiles').insert({
    id: userId,
    display_name: parsed.data.displayName,
    role: 'admin',
    status: 'active',
    name_locked: true,
  });

  if (profileErr) {
    await service.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: 'Admin initialization conflicted with existing admin.' },
      { status: 409 }
    );
  }

  await service.from('private_user_contacts').insert({
    user_id: userId,
    encrypted_email: encryptText(email),
    email_hmac: hmacEmail(email),
  });

  await logAuditEvent(service, {
    actorId: userId,
    action: 'admin.bootstrapped',
    targetType: 'profile',
    targetId: userId,
    metadata: { displayName: parsed.data.displayName },
  });

  return NextResponse.json({ ok: true }, { status: 201 });
}
