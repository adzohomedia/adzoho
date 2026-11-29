import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { buildAdminDigestData } from '@/lib/data/queries';
import { sendAdminDigestEmail } from '@/lib/email/notifier';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function GET() {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { digest } = await buildAdminDigestData();
  return NextResponse.json({ digest });
}

export async function POST() {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { adminEmail, digest } = await buildAdminDigestData();
  if (!adminEmail) {
    return NextResponse.json(
      { error: 'Admin contact email unavailable.' },
      { status: 404 }
    );
  }

  const emailResult = await sendAdminDigestEmail({ adminEmail, digest });
  const service = createServiceSupabaseClient();
  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'digest.sent',
    targetType: 'admin_digest',
    metadata: {
      trigger: 'manual',
      emailDispatched: emailResult.sent,
      openTicketCount: digest.openTicketCount,
      slaBreaches: digest.slaBreachedGroups.length,
    },
  });

  return NextResponse.json({ ok: true, emailResult, digest });
}
