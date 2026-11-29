import { NextResponse } from 'next/server';
import {
  createServerSupabaseClient,
  createServiceSupabaseClient,
} from '@/lib/supabase/server';
import { loginSchema } from '@/lib/security/validation';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { getServerSecrets, isServerConfigured } from '@/lib/security/env';
import { hmacEmail, normalizeEmail } from '@/lib/security/crypto';
import { logAuditEvent } from '@/lib/security/audit';
import { getHomePathForRole } from '@/lib/data/auth';
import type { UserRole } from '@/lib/data/types';

export async function POST(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json(
      { error: 'Supabase environment variables are not configured.' },
      { status: 503 }
    );
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `login:${ip}`,
    limit: 15,
    windowSeconds: 300,
  });

  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please wait a few minutes.' },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid credentials.' },
      { status: 400 }
    );
  }

  const email = normalizeEmail(parsed.data.email);

  // Per-account HMAC rate limit blocks distributed credential stuffing without storing raw emails
  const inviteSecret = process.env.INVITE_SIGNING_SECRET?.trim() ?? '';
  if (inviteSecret.length >= 16) {
    const accountRl = await checkRateLimit({
      key: `login:acct:${hmacEmail(email, inviteSecret)}`,
      limit: 10,
      windowSeconds: 600,
    });
    if (!accountRl.allowed) {
      return NextResponse.json(
        { error: 'Too many login attempts for this account. Please wait a few minutes.' },
        { status: 429 }
      );
    }
  }

  const supabase = await createServerSupabaseClient();

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return NextResponse.json(
      { error: 'Invalid email or password.' },
      { status: 401 }
    );
  }

  const service = createServiceSupabaseClient();
  const { data: profile } = await service
    .from('profiles')
    .select('id, role, status')
    .eq('id', data.user.id)
    .maybeSingle();

  if (!profile || profile.status !== 'active') {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: 'This account is suspended or has not completed onboarding.' },
      { status: 403 }
    );
  }

  if (profile.role === 'admin') {
    const { adminEmail } = getServerSecrets();
    if (adminEmail && email !== adminEmail) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: 'Admin login is restricted to the configured admin email.' },
        { status: 403 }
      );
    }
  }

  const redirectTo = getHomePathForRole(profile.role as UserRole);

  if (typeof supabase.auth.mfa?.getAuthenticatorAssuranceLevel === 'function') {
    const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalData && aalData.nextLevel === 'aal2' && aalData.currentLevel !== 'aal2') {
      const { data: factorsData } = await supabase.auth.mfa.listFactors();
      const verifiedTotp = factorsData?.totp?.find((f) => f.status === 'verified');
      if (verifiedTotp) {
        await logAuditEvent(service, {
          actorId: data.user.id,
          action: 'auth.mfa_challenged',
          targetType: 'profile',
          targetId: data.user.id,
          metadata: { role: profile.role },
        });
        return NextResponse.json({
          ok: true,
          mfaRequired: true,
          factorId: verifiedTotp.id,
          redirectTo,
        });
      }
    }
  }

  await logAuditEvent(service, {
    actorId: data.user.id,
    action: 'auth.login',
    targetType: 'profile',
    targetId: data.user.id,
    metadata: { role: profile.role },
  });

  return NextResponse.json({
    ok: true,
    mfaRequired: false,
    redirectTo,
  });
}
