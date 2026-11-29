import { NextResponse } from 'next/server';
import { requireApiUser, verifyGroupAccess } from '@/lib/data/auth';
import { isUuid, updateTicketSchema } from '@/lib/security/validation';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; ticketId: string }> }
) {
  const auth = await requireApiUser(['admin', 'employee']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `ticket-patch:${auth.ctx.userId}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const { id: groupId, ticketId } = await context.params;
  if (!isUuid(groupId) || !isUuid(ticketId)) {
    return NextResponse.json(
      { error: 'Invalid group or ticket identifier.' },
      { status: 400 }
    );
  }

  const access = await verifyGroupAccess({
    userId: auth.ctx.userId,
    role: auth.ctx.profile.role,
    groupId,
  });

  if (!access.allowed) {
    return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = updateTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid ticket update.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();

  // Verify any assignee belongs to active team/admin and has access to this specific group (blocks cross-group IDOR)
  if (parsed.data.assignedTo !== undefined && parsed.data.assignedTo !== null) {
    const { data: assignee } = await service
      .from('profiles')
      .select('id, role, status')
      .eq('id', parsed.data.assignedTo)
      .maybeSingle();

    if (
      !assignee ||
      assignee.status !== 'active' ||
      (assignee.role !== 'admin' && assignee.role !== 'employee')
    ) {
      return NextResponse.json(
        { error: 'Assignee must be an active agency team member or administrator.' },
        { status: 400 }
      );
    }

    if (assignee.role === 'employee') {
      const { data: membership } = await service
        .from('group_members')
        .select('user_id')
        .eq('group_id', groupId)
        .eq('user_id', parsed.data.assignedTo)
        .maybeSingle();

      if (!membership) {
        return NextResponse.json(
          { error: 'Selected employee does not belong to this group.' },
          { status: 400 }
        );
      }
    }
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) {
    updates.status = parsed.data.status;
    updates.resolved_at =
      parsed.data.status === 'resolved' ? new Date().toISOString() : null;
  }
  if (parsed.data.priority !== undefined) {
    updates.priority = parsed.data.priority;
  }
  if (parsed.data.assignedTo !== undefined) {
    updates.assigned_to = parsed.data.assignedTo;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No updates provided.' }, { status: 400 });
  }

  const { data: ticket, error } = await service
    .from('tickets')
    .update(updates)
    .eq('id', ticketId)
    .eq('group_id', groupId)
    .select('id, status, priority, assigned_to, resolved_at')
    .maybeSingle();

  if (error || !ticket) {
    return NextResponse.json({ error: 'Ticket not found.' }, { status: 404 });
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'ticket.updated',
    targetType: 'ticket',
    targetId: ticketId,
    metadata: { groupId, ...updates },
  });

  return NextResponse.json({ ticket });
}
