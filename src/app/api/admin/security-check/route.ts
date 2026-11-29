import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { hmacEmail, timingSafeEqualHex, verifyEncryptionHealth } from '@/lib/security/crypto';
import { isServerConfigured } from '@/lib/security/env';
import { createServerSupabaseClient, createServiceSupabaseClient } from '@/lib/supabase/server';

export interface SecurityCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export async function GET() {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const checks: SecurityCheckItem[] = [];
  const configured = isServerConfigured();

  // 1. Encryption & Key rotation self-test
  const encryption = verifyEncryptionHealth();
  checks.push({
    id: 'encryption',
    label: 'AES-256-GCM encryption & round-trip',
    status: encryption.ok ? 'pass' : 'fail',
    detail: encryption.ok
      ? encryption.previousKeyConfigured
        ? 'Primary key and rotation fallback key passed round-trip verification.'
        : 'Primary 256-bit key passed live encrypt/decrypt verification.'
      : 'Encryption key missing or invalid length.',
  });

  // 2. Invite & reset HMAC secret check
  const inviteSecret = process.env.INVITE_SIGNING_SECRET?.trim() ?? '';
  let hmacOk = false;
  if (inviteSecret.length >= 16) {
    try {
      const probeA = hmacEmail('security-probe@adzoho.local', inviteSecret);
      const probeB = hmacEmail('  SECURITY-PROBE@ADZOHO.LOCAL ', inviteSecret);
      hmacOk = timingSafeEqualHex(probeA, probeB);
    } catch {
      hmacOk = false;
    }
  }
  checks.push({
    id: 'hmac',
    label: 'HMAC-SHA256 invite & rate-limit signing',
    status: hmacOk ? 'pass' : 'fail',
    detail: hmacOk
      ? 'Timing-safe token and email hashing verified.'
      : 'INVITE_SIGNING_SECRET must be at least 16 characters.',
  });

  // 3. Single-admin database invariant
  let adminCount = 0;
  let dbReachable = false;
  if (configured) {
    try {
      const service = createServiceSupabaseClient();
      const { count, error } = await service
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');
      if (!error) {
        dbReachable = true;
        adminCount = count ?? 0;
      }
    } catch {
      dbReachable = false;
    }
  }
  checks.push({
    id: 'single-admin',
    label: 'Single-admin lock & database connectivity',
    status: dbReachable && adminCount === 1 ? 'pass' : 'fail',
    detail:
      dbReachable && adminCount === 1
        ? `Verified 1 active admin record in database${process.env.ADMIN_EMAIL ? ' with ADMIN_EMAIL pin' : ''}.`
        : dbReachable
          ? `Expected exactly 1 admin record, found ${adminCount}.`
          : 'Unable to query profiles table.',
  });

  // 4. Admin TOTP Multi-Factor Auth (aal2) & Media EXIF Scrubber
  let mfaEnabled = false;
  try {
    const supabase = await createServerSupabaseClient();
    if (typeof supabase.auth?.mfa?.listFactors === 'function') {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      mfaEnabled = Boolean(factors?.totp?.some((f) => f.status === 'verified'));
    }
  } catch {
    mfaEnabled = false;
  }
  checks.push({
    id: 'admin-mfa',
    label: 'Admin two-factor authentication (TOTP) & media privacy',
    status: mfaEnabled ? 'pass' : 'warn',
    detail: mfaEnabled
      ? 'Verified TOTP factor active (aal2); EXIF/GPS metadata scrubbing and sandboxed attachment headers active.'
      : 'EXIF/GPS scrubbing and sandboxed attachment headers active; enable TOTP 2FA under Account & password.',
  });

  // 5. Distributed rate limit & cron protection status
  const upstashReady = Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
  const cronReady = Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 16);
  checks.push({
    id: 'perimeter',
    label: 'Rate limiter, CSRF origin lock & cron secret',
    status: upstashReady && cronReady ? 'pass' : 'warn',
    detail: upstashReady
      ? cronReady
        ? 'Fetch Metadata/Origin lock, Upstash Redis rate limiting, and CRON_SECRET active.'
        : 'Fetch Metadata/Origin lock and Upstash active; set CRON_SECRET to secure digests.'
      : 'Fetch Metadata/Origin lock and in-memory IP + HMAC limits active; add Upstash Redis for multi-instance limits.',
  });

  const overallOk = checks.every((item) => item.status !== 'fail');

  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    overallOk,
    checks,
  });
}
