import { NextResponse } from 'next/server';
import { requireApiUser, verifyGroupAccess } from '@/lib/data/auth';
import { createTicketSchema, isUuid } from '@/lib/security/validation';
import { decryptText, encryptText } from '@/lib/security/crypto';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';
import { sendActivityNotification } from '@/lib/email/notifier';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id: groupId } = await context.params;
  if (!isUuid(groupId)) {
    return NextResponse.json({ error: 'Invalid group ID.' }, { status: 400 });
  }
  const access = await verifyGroupAccess({
    userId: auth.ctx.userId,
    role: auth.ctx.profile.role,
    groupId,
  });

  if (!access.allowed) {
    return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
  }
  if (access.groupArchived) {
    return NextResponse.json(
      { error: 'Archived groups cannot accept new tickets.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = createTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid ticket.' },
      { status: 400 }
    );
  }

  const service = createServiceSupabaseClient();

  const { data: ticket, error: ticketErr } = await service
    .from('tickets')
    .insert({
      group_id: groupId,
      raised_by: auth.ctx.userId,
      title: parsed.data.title,
      priority: parsed.data.priority,
      status: 'open',
    })
    .select('id, title, status, priority, created_at')
    .single();

  if (ticketErr || !ticket) {
    return NextResponse.json({ error: 'Failed to create ticket.' }, { status: 500 });
  }

  const { data: msg, error: msgErr } = await service
    .from('messages')
    .insert({
      group_id: groupId,
      ticket_id: ticket.id,
      sender_id: auth.ctx.userId,
      encrypted_content: encryptText(parsed.data.initialMessage),
      is_internal: false,
      source: 'web',
      read_by_admin: auth.ctx.profile.role === 'admin',
    })
    .select('id')
    .single();

  if (msgErr || !msg) {
    await service.from('tickets').delete().eq('id', ticket.id);
    return NextResponse.json(
      { error: 'Failed to save ticket opening message.' },
      { status: 500 }
    );
  }

  if (parsed.data.attachmentIds.length > 0) {
    await service
      .from('attachments')
      .update({
        message_id: msg.id,
        is_internal: false,
      })
      .in('id', parsed.data.attachmentIds)
      .eq('group_id', groupId)
      .eq('uploaded_by', auth.ctx.userId)
      .is('message_id', null);
  }

  await service
    .from('groups')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', groupId);

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'ticket.created',
    targetType: 'ticket',
    targetId: ticket.id as string,
    metadata: {
      groupId,
      title: ticket.title,
      priority: ticket.priority,
    },
  });

  if (parsed.data.priority === 'urgent' && process.env.RESEND_API_KEY) {
    try {
      const [{ data: grp }, { data: members }, { data: adminProfile }] = await Promise.all([
        service.from('groups').select('name').eq('id', groupId).single(),
        service
          .from('group_members')
          .select('user_id')
          .eq('group_id', groupId)
          .neq('user_id', auth.ctx.userId),
        service.from('profiles').select('id').eq('role', 'admin').eq('status', 'active').maybeSingle(),
      ]);

      const memberIds = (members ?? []).map((m) => m.user_id as string);
      const { data: staffProfiles } = memberIds.length
        ? await service
            .from('profiles')
            .select('id')
            .in('id', memberIds)
            .eq('role', 'employee')
            .eq('status', 'active')
        : { data: [] };

      const employeeIds = (staffProfiles ?? []).map((p) => p.id as string);
      const adminId = adminProfile && adminProfile.id !== auth.ctx.userId ? (adminProfile.id as string) : null;
      const allNotifyIds = Array.from(new Set([...employeeIds, ...(adminId ? [adminId] : [])]));

      if (grp && allNotifyIds.length > 0) {
        const { data: contacts } = await service
          .from('private_user_contacts')
          .select('user_id, encrypted_email')
          .in('user_id', allNotifyIds);

        const employeeEmails: string[] = [];
        const adminEmails: string[] = [];
        for (const c of contacts ?? []) {
          try {
            const addr = decryptText(c.encrypted_email as string);
            if (c.user_id === adminId) adminEmails.push(addr);
            else employeeEmails.push(addr);
          } catch {
            continue;
          }
        }

        if (employeeEmails.length > 0) {
          await sendActivityNotification({
            recipientEmails: employeeEmails,
            senderDisplayName: `${auth.ctx.profile.display_name} (Urgent issue)`,
            groupName: grp.name as string,
            groupPath: `/app/groups/${groupId}`,
          });
        }
        if (adminEmails.length > 0) {
          await sendActivityNotification({
            recipientEmails: adminEmails,
            senderDisplayName: `${auth.ctx.profile.display_name} (Urgent issue)`,
            groupName: grp.name as string,
            groupPath: `/admin/groups/${groupId}`,
          });
        }
      }
    } catch {
      // Never block ticket creation if email dispatch fails
    }
  }

  return NextResponse.json({ ticket }, { status: 201 });
}
