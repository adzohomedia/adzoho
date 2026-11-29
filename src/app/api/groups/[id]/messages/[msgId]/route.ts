import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/data/auth';
import { isUuid } from '@/lib/security/validation';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

const patchMessageSchema = z.object({
  redacted: z.boolean().optional(),
  readByAdmin: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; msgId: string }> }
) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `msg-patch:${auth.ctx.userId}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const { id: groupId, msgId } = await context.params;
  if (!isUuid(groupId) || !isUuid(msgId)) {
    return NextResponse.json(
      { error: 'Invalid group or message identifier.' },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = patchMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid update payload.' }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.redacted !== undefined) updates.redacted = parsed.data.redacted;
  if (parsed.data.readByAdmin !== undefined) {
    updates.read_by_admin = parsed.data.readByAdmin;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }

  const service = createServiceSupabaseClient();
  const { data: msg, error } = await service
    .from('messages')
    .update(updates)
    .eq('id', msgId)
    .eq('group_id', groupId)
    .select('id, redacted, read_by_admin')
    .maybeSingle();

  if (error || !msg) {
    return NextResponse.json({ error: 'Message not found.' }, { status: 404 });
  }

  if (parsed.data.redacted !== undefined) {
    await logAuditEvent(service, {
      actorId: auth.ctx.userId,
      action: 'message.redacted',
      targetType: 'message',
      targetId: msgId,
      metadata: { groupId, redacted: parsed.data.redacted },
    });
  }

  return NextResponse.json({ message: msg });
}
