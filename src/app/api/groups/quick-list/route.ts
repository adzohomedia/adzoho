import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { listGroupsForUser } from '@/lib/data/queries';
import { checkRateLimit } from '@/lib/security/rate-limit';

export async function GET() {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `quick-list:${auth.ctx.userId}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const groups = await listGroupsForUser({
    userId: auth.ctx.userId,
    role: auth.ctx.profile.role,
    includeArchived: false,
  });

  return NextResponse.json({
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      projectCode: g.projectCode,
      unreadCount: g.unreadCount,
    })),
  });
}
