import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/data/auth';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

const mfaEventSchema = z.object({
  event: z.enum(['enrolled', 'verified', 'removed']),
  factorId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `mfa-audit:${auth.ctx.userId}`,
    limit: 20,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = mfaEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid MFA audit payload.' }, { status: 400 });
  }

  const actionMap = {
    enrolled: 'auth.mfa_enrolled',
    verified: 'auth.mfa_verified',
    removed: 'auth.mfa_removed',
  } as const;

  const service = createServiceSupabaseClient();
  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: actionMap[parsed.data.event],
    targetType: 'profile',
    targetId: auth.ctx.userId,
    metadata: parsed.data.factorId ? { factorId: parsed.data.factorId } : {},
  });

  return NextResponse.json({ ok: true });
}
