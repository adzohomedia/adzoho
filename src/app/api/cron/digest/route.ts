import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { buildAdminDigestData } from '@/lib/data/queries';
import { sendAdminDigestEmail } from '@/lib/email/notifier';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';
import { timingSafeEqualHex } from '@/lib/security/crypto';
import { isServerConfigured } from '@/lib/security/env';

export async function GET(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json({ error: 'Server not configured.' }, { status: 503 });
  }

  const cronSecret = process.env.CRON_SECRET ?? '';
  if (!cronSecret || cronSecret.length < 16) {
    return NextResponse.json(
      { error: 'CRON_SECRET is not configured.' },
      { status: 501 }
    );
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${cronSecret}`;
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest('hex');
  const providedHash = crypto.createHash('sha256').update(authHeader, 'utf8').digest('hex');

  if (!timingSafeEqualHex(expectedHash, providedHash)) {
    return NextResponse.json({ error: 'Unauthorized cron trigger.' }, { status: 401 });
  }

  const { adminUserId, adminEmail, digest } = await buildAdminDigestData();
  if (!adminEmail) {
    return NextResponse.json({ ok: true, skipped: 'No active admin email found.', digest });
  }

  const emailResult = await sendAdminDigestEmail({ adminEmail, digest });
  const service = createServiceSupabaseClient();
  await logAuditEvent(service, {
    actorId: adminUserId,
    action: 'digest.sent',
    targetType: 'admin_digest',
    metadata: {
      trigger: 'cron',
      emailDispatched: emailResult.sent,
      openTicketCount: digest.openTicketCount,
      slaBreaches: digest.slaBreachedGroups.length,
    },
  });

  return NextResponse.json({ ok: true, emailResult, digest });
}
