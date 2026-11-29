import { NextResponse } from 'next/server';
import { requireApiUser, verifyGroupAccess } from '@/lib/data/auth';
import { getGroupWorkspaceData } from '@/lib/data/queries';
import { sendMessageSchema, isUuid } from '@/lib/security/validation';
import { encryptText, decryptText } from '@/lib/security/crypto';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';
import { sendActivityNotification } from '@/lib/email/notifier';

export async function GET(
  _request: Request,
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
    return NextResponse.json({ error: 'Access denied to this group.' }, { status: 403 });
  }

  const workspace = await getGroupWorkspaceData({
    groupId,
    viewerRole: auth.ctx.profile.role,
    viewerId: auth.ctx.userId,
  });

  if (!workspace.group) {
    return NextResponse.json({ error: 'Group not found.' }, { status: 404 });
  }

  return NextResponse.json(workspace);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `msg:${auth.ctx.userId}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded. Slow down a bit.' },
      { status: 429 }
    );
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
    return NextResponse.json({ error: 'Access denied to this group.' }, { status: 403 });
  }
  if (access.groupArchived) {
    return NextResponse.json(
      { error: 'This group is archived and read-only.' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = sendMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid message.' },
      { status: 400 }
    );
  }

  // Clients can never create internal team notes
  if (parsed.data.isInternal && auth.ctx.profile.role === 'client') {
    return NextResponse.json(
      { error: 'Clients cannot post internal notes.' },
      { status: 403 }
    );
  }

  const isInternal =
    auth.ctx.profile.role === 'client' ? false : parsed.data.isInternal;

  const service = createServiceSupabaseClient();

  if (parsed.data.attachmentIds.length > 0) {
    const { data: pendingAtts } = await service
      .from('attachments')
      .select('id')
      .in('id', parsed.data.attachmentIds)
      .eq('group_id', groupId)
      .eq('uploaded_by', auth.ctx.userId)
      .is('message_id', null);

    if ((pendingAtts ?? []).length === 0 && parsed.data.content.length === 0) {
      return NextResponse.json(
        { error: 'Valid pending attachments or message text are required.' },
        { status: 400 }
      );
    }
  }

  if (parsed.data.ticketId) {
    const { data: ticket } = await service
      .from('tickets')
      .select('id, group_id')
      .eq('id', parsed.data.ticketId)
      .eq('group_id', groupId)
      .maybeSingle();

    if (!ticket) {
      return NextResponse.json(
        { error: 'Ticket does not belong to this group.' },
        { status: 400 }
      );
    }
  }

  const encryptedContent = encryptText(parsed.data.content);

  const { data: inserted, error: insertErr } = await service
    .from('messages')
    .insert({
      group_id: groupId,
      ticket_id: parsed.data.ticketId ?? null,
      sender_id: auth.ctx.userId,
      encrypted_content: encryptedContent,
      is_internal: isInternal,
      source: 'web',
      read_by_admin: auth.ctx.profile.role === 'admin',
    })
    .select('id, created_at')
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json({ error: 'Failed to store message.' }, { status: 500 });
  }

  if (parsed.data.attachmentIds.length > 0) {
    await service
      .from('attachments')
      .update({
        message_id: inserted.id,
        is_internal: isInternal,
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

  if (parsed.data.ticketId) {
    await service
      .from('tickets')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', parsed.data.ticketId);
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'message.sent',
    targetType: 'message',
    targetId: inserted.id as string,
    metadata: {
      groupId,
      ticketId: parsed.data.ticketId ?? null,
      isInternal,
      attachmentCount: parsed.data.attachmentIds.length,
    },
  });

  // Fire optional privacy-safe notifications if RESEND_API_KEY is configured
  if (process.env.RESEND_API_KEY) {
    try {
      const [{ data: grp }, { data: members }] = await Promise.all([
        service
          .from('groups')
          .select('name, relay_address')
          .eq('id', groupId)
          .single(),
        service
          .from('group_members')
          .select('user_id')
          .eq('group_id', groupId)
          .neq('user_id', auth.ctx.userId),
      ]);

      const memberIds = (members ?? []).map((m) => m.user_id as string);
      if (grp && memberIds.length > 0) {
        const { data: targetProfiles } = await service
          .from('profiles')
          .select('id, role, status')
          .in('id', memberIds)
          .eq('status', 'active');

        const employeeEmails: string[] = [];
        const clientEmails: string[] = [];

        const eligibleIds = (targetProfiles ?? [])
          .filter((p) => !isInternal || p.role !== 'client')
          .map((p) => p.id as string);

        if (eligibleIds.length > 0) {
          const { data: contacts } = await service
            .from('private_user_contacts')
            .select('user_id, encrypted_email')
            .in('user_id', eligibleIds);

          const roleById = new Map<string, string>(
            (targetProfiles ?? []).map((p) => [p.id as string, p.role as string])
          );

          for (const c of contacts ?? []) {
            try {
              const decrypted = decryptText(c.encrypted_email as string);
              const role = roleById.get(c.user_id as string);
              if (role === 'client') clientEmails.push(decrypted);
              else employeeEmails.push(decrypted);
            } catch {
              // ignore unparseable contact
            }
          }
        }

        if (employeeEmails.length > 0) {
          await sendActivityNotification({
            recipientEmails: employeeEmails,
            senderDisplayName: auth.ctx.profile.display_name,
            groupName: grp.name as string,
            groupPath: `/app/groups/${groupId}`,
          });
        }
        if (clientEmails.length > 0 && !isInternal) {
          await sendActivityNotification({
            recipientEmails: clientEmails,
            senderDisplayName: auth.ctx.profile.display_name,
            groupName: grp.name as string,
            groupPath: `/portal/groups/${groupId}`,
          });
        }
      }
    } catch {
      // Notification errors never block message delivery
    }
  }

  return NextResponse.json(
    { ok: true, messageId: inserted.id, createdAt: inserted.created_at },
    { status: 201 }
  );
}
