import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { isUuid } from '@/lib/security/validation';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: 'Invalid invite identifier.' }, { status: 400 });
  }

  const service = createServiceSupabaseClient();

  const { data: updated, error } = await service
    .from('invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .is('used_at', null)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json(
      { error: 'Invite cannot be revoked (already used, revoked, or missing).' },
      { status: 404 }
    );
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'invite.revoked',
    targetType: 'invitation',
    targetId: id,
  });

  return NextResponse.json({ ok: true });
}
