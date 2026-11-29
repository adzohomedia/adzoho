import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { isUuid, updateMemberSchema } from '@/lib/security/validation';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: 'Invalid member identifier.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();
  const { data: existing } = await service
    .from('profiles')
    .select('id, role')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Member not found.' }, { status: 404 });
  }

  // Never allow suspending the single admin account
  if (existing.role === 'admin' && parsed.data.status === 'suspended') {
    return NextResponse.json(
      { error: 'The single admin account cannot be suspended.' },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.displayName !== undefined) {
    updates.display_name = parsed.data.displayName;
  }
  if (parsed.data.status !== undefined) {
    updates.status = parsed.data.status;
  }
  if (parsed.data.nameLocked !== undefined) {
    updates.name_locked = parsed.data.nameLocked;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No updates provided.' }, { status: 400 });
  }

  // Enforce ban/unban at Supabase Auth level too so suspended tokens cannot refresh
  if (
    parsed.data.status !== undefined &&
    typeof service.auth?.admin?.updateUserById === 'function'
  ) {
    const banDuration = parsed.data.status === 'suspended' ? '876000h' : 'none';
    const { error: authBanErr } = await service.auth.admin.updateUserById(id, {
      ban_duration: banDuration,
    });
    if (authBanErr) {
      return NextResponse.json(
        { error: 'Failed to synchronize authentication lock.' },
        { status: 500 }
      );
    }
  }

  const { data: updated, error } = await service
    .from('profiles')
    .update(updates)
    .eq('id', id)
    .select('id, display_name, role, status, name_locked')
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: 'Failed to update member.' }, { status: 500 });
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'member.updated',
    targetType: 'profile',
    targetId: id,
    metadata: updates,
  });

  return NextResponse.json({ member: updated });
}
