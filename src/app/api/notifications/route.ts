import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { getNotificationFeedForUser } from '@/lib/data/notifications';
import { checkRateLimit } from '@/lib/security/rate-limit';

export async function GET(request: Request) {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `notif-web:${auth.ctx.userId}`,
    limit: 90,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const url = new URL(request.url);
  const since = url.searchParams.get('since');

  const feed = await getNotificationFeedForUser({
    userId: auth.ctx.userId,
    role: auth.ctx.profile.role,
    sinceIso: since,
  });

  return NextResponse.json({ ok: true, ...feed });
}
