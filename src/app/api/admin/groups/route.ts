import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireApiUser } from '@/lib/data/auth';
import { listGroupsForUser } from '@/lib/data/queries';
import { createGroupSchema } from '@/lib/security/validation';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function GET() {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const groups = await listGroupsForUser({
    userId: auth.ctx.userId,
    role: 'admin',
    includeArchived: true,
  });

  return NextResponse.json({ groups });
}

export async function POST(request: Request) {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = createGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid input.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();
  const relaySuffix = crypto.randomBytes(4).toString('hex');
  const relayAddress = `${parsed.data.projectCode}-${relaySuffix}@relay.pending.local`;

  const { data: group, error } = await service
    .from('groups')
    .insert({
      name: parsed.data.name,
      project_code: parsed.data.projectCode,
      description: parsed.data.description,
      sla_hours: parsed.data.slaHours,
      relay_address: relayAddress,
      created_by: auth.ctx.userId,
    })
    .select('id, name, project_code, description, sla_hours, archived, relay_address, created_at')
    .single();

  if (error || !group) {
    const message =
      error?.code === '23505'
        ? 'That project code is already in use.'
        : 'Could not create group.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'group.created',
    targetType: 'group',
    targetId: group.id as string,
    metadata: {
      name: group.name,
      projectCode: group.project_code,
    },
  });

  return NextResponse.json({ group }, { status: 201 });
}
