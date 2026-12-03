import { NextResponse } from 'next/server';
import { verifyMobileFeedToken } from '@/lib/security/crypto';
import { getServerSecrets, isServerConfigured } from '@/lib/security/env';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { getNotificationFeedForUser } from '@/lib/data/notifications';
import type { UserRole } from '@/lib/data/types';

export async function GET(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json({ error: 'Server unavailable.' }, { status: 503 });
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : '';
  if (!token) {
    return NextResponse.json({ error: 'Missing device token.' }, { status: 401 });
  }

  const claims = verifyMobileFeedToken(token);
  if (!claims) {
    return NextResponse.json({ error: 'Invalid or expired device token.' }, { status: 401 });
  }

  const rl = await checkRateLimit({
    key: `mobile-notif:${claims.userId}`,
    limit: 90,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const service = createServiceSupabaseClient();
  const { data: profile } = await service
    .from('profiles')
    .select('id, role, status')
    .eq('id', claims.userId)
    .maybeSingle();

  if (!profile || profile.status !== 'active' || profile.role !== claims.role) {
    return NextResponse.json({ error: 'Account access revoked.' }, { status: 403 });
  }

  if (profile.role === 'admin') {
    const { adminEmail } = getServerSecrets();
    if (adminEmail) {
      const { data: authUserRes } = await service.auth.admin.getUserById(claims.userId);
      if (authUserRes?.user?.email?.trim().toLowerCase() !== adminEmail) {
        return NextResponse.json({ error: 'Admin email mismatch.' }, { status: 403 });
      }
    }
  }

  const url = new URL(request.url);
  const since = url.searchParams.get('since');

  const feed = await getNotificationFeedForUser({
    userId: claims.userId,
    role: profile.role as UserRole,
    sinceIso: since,
  });

  return NextResponse.json({ ok: true, ...feed });
}
