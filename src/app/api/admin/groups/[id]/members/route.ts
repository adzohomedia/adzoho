import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { groupMemberMutationSchema, isUuid } from '@/lib/security/validation';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id: groupId } = await context.params;
  if (!isUuid(groupId)) {
    return NextResponse.json({ error: 'Invalid group identifier.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = groupMemberMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid member ID.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();
  const [{ data: targetGroup }, { data: targetProfile }] = await Promise.all([
    service.from('groups').select('id').eq('id', groupId).maybeSingle(),
    service
      .from('profiles')
      .select('id, display_name, role, status')
      .eq('id', parsed.data.userId)
      .maybeSingle(),
  ]);

  if (!targetGroup) {
    return NextResponse.json({ error: 'Group not found.' }, { status: 404 });
  }

  if (!targetProfile) {
    return NextResponse.json({ error: 'Member not found.' }, { status: 404 });
  }

  if (targetProfile.status !== 'active') {
    return NextResponse.json(
      { error: 'Restore suspended member before assigning to a group.' },
      { status: 400 }
    );
  }

  const { error } = await service.from('group_members').upsert(
    {
      group_id: groupId,
      user_id: parsed.data.userId,
      added_by: auth.ctx.userId,
    },
    { onConflict: 'group_id,user_id' }
  );

  if (error) {
    return NextResponse.json({ error: 'Could not add member to group.' }, { status: 400 });
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'group.member_added',
    targetType: 'group',
    targetId: groupId,
    metadata: {
      memberId: parsed.data.userId,
      displayName: targetProfile.display_name,
      role: targetProfile.role,
    },
  });

  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id: groupId } = await context.params;
  if (!isUuid(groupId)) {
    return NextResponse.json({ error: 'Invalid group identifier.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = groupMemberMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid member ID.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();
  const { error } = await service
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', parsed.data.userId);

  if (error) {
    return NextResponse.json({ error: 'Could not remove member.' }, { status: 400 });
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'group.member_removed',
    targetType: 'group',
    targetId: groupId,
    metadata: { memberId: parsed.data.userId },
  });

  return NextResponse.json({ ok: true });
}
