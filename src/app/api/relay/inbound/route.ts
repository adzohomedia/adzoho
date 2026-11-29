import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import {
  encryptText,
  hmacEmail,
  normalizeEmail,
  timingSafeEqualHex,
} from '@/lib/security/crypto';
import {
  extractEmailAddress,
  stripQuotedEmailReply,
  verifySvixSignature,
} from '@/lib/email/relay';
import { isServerConfigured } from '@/lib/security/env';
import { logAuditEvent } from '@/lib/security/audit';

interface NormalizedRelayMessage {
  to: string;
  from: string;
  text: string;
}

function parseInboundPayload(payload: unknown): NormalizedRelayMessage | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  // Resend webhook shape: { type: 'email.received', data: { from, to: [...], text } }
  const sourceObj =
    obj.data && typeof obj.data === 'object'
      ? (obj.data as Record<string, unknown>)
      : obj;

  const rawTo = Array.isArray(sourceObj.to)
    ? String(sourceObj.to[0] ?? '')
    : Array.isArray(sourceObj.ToFull) &&
        sourceObj.ToFull[0] &&
        typeof sourceObj.ToFull[0] === 'object'
      ? String((sourceObj.ToFull[0] as Record<string, unknown>).Email ?? '')
      : String(sourceObj.to ?? sourceObj.To ?? '');

  const rawFrom =
    sourceObj.FromFull && typeof sourceObj.FromFull === 'object'
      ? String((sourceObj.FromFull as Record<string, unknown>).Email ?? '')
      : String(sourceObj.from ?? sourceObj.From ?? '');

  const rawText = String(
    sourceObj.StrippedTextReply ??
      sourceObj.text ??
      sourceObj.TextBody ??
      ''
  ).trim();

  const to = extractEmailAddress(rawTo);
  const from = extractEmailAddress(rawFrom);
  const text = stripQuotedEmailReply(rawText).slice(0, 8000);

  if (!to.includes('@') || !from.includes('@') || !text) {
    return null;
  }

  return { to, from, text };
}

/**
 * Inbound email relay endpoint — ready to connect once a custom domain's MX records
 * point to Resend/Postmark. Supports Resend Svix webhook signatures or x-relay-secret.
 */
export async function POST(request: Request) {
  if (!isServerConfigured()) {
    return NextResponse.json({ error: 'Server not configured.' }, { status: 503 });
  }

  const inboundRelaySecret = process.env.INBOUND_RELAY_SECRET ?? '';
  const resendWebhookSecret = process.env.RESEND_WEBHOOK_SECRET ?? '';

  if (!inboundRelaySecret && !resendWebhookSecret) {
    return NextResponse.json(
      {
        error:
          'Inbound relay requires a custom domain and INBOUND_RELAY_SECRET or RESEND_WEBHOOK_SECRET.',
      },
      { status: 501 }
    );
  }

  const rawBody = await request.text();
  let authorized = false;

  const svixId = request.headers.get('svix-id') ?? '';
  const svixTs = request.headers.get('svix-timestamp') ?? '';
  const svixSig = request.headers.get('svix-signature') ?? '';

  if (resendWebhookSecret && svixId && svixTs && svixSig) {
    authorized = verifySvixSignature({
      rawBody,
      svixId,
      svixTimestamp: svixTs,
      svixSignature: svixSig,
      webhookSecret: resendWebhookSecret,
    });
  } else if (inboundRelaySecret) {
    const providedSecret = request.headers.get('x-relay-secret') ?? '';
    const expectedHash = crypto
      .createHash('sha256')
      .update(inboundRelaySecret, 'utf8')
      .digest('hex');
    const providedHash = crypto
      .createHash('sha256')
      .update(providedSecret, 'utf8')
      .digest('hex');
    authorized = timingSafeEqualHex(expectedHash, providedHash);
  }

  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized relay webhook.' }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = parseInboundPayload(json);
  if (!parsed) {
    return NextResponse.json({ error: 'Invalid relay payload.' }, { status: 400 });
  }

  const service = createServiceSupabaseClient();
  const targetRelay = normalizeEmail(parsed.to);
  const senderHmac = hmacEmail(parsed.from);

  const [{ data: group }, { data: contact }] = await Promise.all([
    service
      .from('groups')
      .select('id, archived')
      .eq('relay_address', targetRelay)
      .maybeSingle(),
    service
      .from('private_user_contacts')
      .select('user_id')
      .eq('email_hmac', senderHmac)
      .maybeSingle(),
  ]);

  if (!group || group.archived || !contact) {
    return NextResponse.json({ error: 'Unknown relay target or sender.' }, { status: 404 });
  }

  const { data: profile } = await service
    .from('profiles')
    .select('id, role, status')
    .eq('id', contact.user_id)
    .maybeSingle();

  if (!profile || profile.status !== 'active') {
    return NextResponse.json({ error: 'Sender inactive.' }, { status: 403 });
  }

  if (profile.role !== 'admin') {
    const { data: member } = await service
      .from('group_members')
      .select('group_id')
      .eq('group_id', group.id)
      .eq('user_id', profile.id)
      .maybeSingle();
    if (!member) {
      return NextResponse.json({ error: 'Sender is not in this group.' }, { status: 403 });
    }
  }

  const { data: msg, error } = await service
    .from('messages')
    .insert({
      group_id: group.id,
      sender_id: profile.id,
      encrypted_content: encryptText(parsed.text),
      is_internal: false,
      source: 'email_relay',
      read_by_admin: profile.role === 'admin',
    })
    .select('id')
    .single();

  if (error || !msg) {
    return NextResponse.json({ error: 'Relay write failed.' }, { status: 500 });
  }

  await logAuditEvent(service, {
    actorId: profile.id as string,
    action: 'relay.inbound',
    targetType: 'message',
    targetId: msg.id as string,
    metadata: { groupId: group.id },
  });

  return NextResponse.json({ ok: true, messageId: msg.id }, { status: 201 });
}
