import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { isUuid, updateGroupSchema } from '@/lib/security/validation';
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
    return NextResponse.json({ error: 'Invalid group ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input.' },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  if (parsed.data.slaHours !== undefined) updates.sla_hours = parsed.data.slaHours;
  if (parsed.data.archived !== undefined) updates.archived = parsed.data.archived;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No changes provided.' }, { status: 400 });
  }

  const service = createServiceSupabaseClient();
  const { data: group, error } = await service
    .from('groups')
    .update(updates)
    .eq('id', id)
    .select('id, name, project_code, description, sla_hours, archived')
    .maybeSingle();

  if (error || !group) {
    return NextResponse.json({ error: 'Group not found.' }, { status: 404 });
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'group.updated',
    targetType: 'group',
    targetId: id,
    metadata: updates,
  });

  return NextResponse.json({ group });
}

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
    return NextResponse.json({ error: 'Invalid group ID.' }, { status: 400 });
  }

  const service = createServiceSupabaseClient();

  const { data: group } = await service
    .from('groups')
    .select('id, name, project_code')
    .eq('id', id)
    .maybeSingle();

  if (!group) {
    return NextResponse.json({ error: 'Group not found.' }, { status: 404 });
  }

  // Wipe private storage files belonging to this group before cascading DB records
  const { data: attachmentRows } = await service
    .from('attachments')
    .select('storage_path')
    .eq('group_id', id);

  const storagePaths = (attachmentRows ?? [])
    .map((row) => row.storage_path as string | null)
    .filter((p): p is string => Boolean(p));

  for (let i = 0; i < storagePaths.length; i += 100) {
    const chunk = storagePaths.slice(i, i + 100);
    await service.storage.from('group-attachments').remove(chunk);
  }

  // Foreign keys on group_members, tickets, messages, attachments, group_read_state use ON DELETE CASCADE;
  // invitations.group_id uses ON DELETE SET NULL.
  const { error: deleteErr } = await service.from('groups').delete().eq('id', id);
  if (deleteErr) {
    return NextResponse.json(
      { error: 'Failed to delete group.' },
      { status: 500 }
    );
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'group.deleted',
    targetType: 'group',
    targetId: id,
    metadata: {
      name: group.name,
      projectCode: group.project_code,
      deletedAttachmentCount: storagePaths.length,
    },
  });

  return NextResponse.json({ ok: true, deletedId: id });
}
