import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { signMobileFeedToken } from '@/lib/security/crypto';

export async function POST() {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `mobile-session:${auth.ctx.userId}`,
    limit: 30,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const token = signMobileFeedToken({
    userId: auth.ctx.userId,
    role: auth.ctx.profile.role,
  });

  return NextResponse.json({
    ok: true,
    token,
    userId: auth.ctx.userId,
    role: auth.ctx.profile.role,
    displayName: auth.ctx.profile.display_name,
    serverTime: new Date().toISOString(),
  });
}
