import 'server-only';
import { getPublicEnv, getServerSecrets } from '@/lib/security/env';
import type { AdminDigestSummary } from '@/lib/data/types';

export interface OutboundEmailResult {
  sent: boolean;
  reason?: string;
}

/**
 * Sends a single-recipient privacy-preserving transactional email.
 * Never batches multiple users into To/Cc/Bcc and never exposes another user's email.
 */
async function sendSingleEmail(params: {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}): Promise<OutboundEmailResult> {
  const { resendApiKey, emailFrom } = getServerSecrets();
  if (!resendApiKey) {
    return { sent: false, reason: 'RESEND_API_KEY not configured' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        ...(params.replyTo ? { reply_to: params.replyTo } : {}),
      }),
    });

    if (!res.ok) {
      return { sent: false, reason: `Provider HTTP ${res.status}` };
    }
    return { sent: true };
  } catch {
    return { sent: false, reason: 'Network dispatch failed' };
  }
}

export async function sendInviteEmail(params: {
  recipientEmail: string;
  displayName: string;
  role: 'client' | 'employee';
  inviteUrl: string;
  groupName?: string | null;
}): Promise<OutboundEmailResult> {
  const groupLine = params.groupName
    ? `Project group: ${params.groupName}\n`
    : '';

  return sendSingleEmail({
    to: params.recipientEmail,
    subject: 'You have been invited to the workspace',
    text: [
      `Hello ${params.displayName},`,
      '',
      `You have been invited as a ${params.role}.`,
      groupLine.trimEnd(),
      'Your email stays private inside the workspace — other members only see your display name.',
      '',
      `Accept your invitation here: ${params.inviteUrl}`,
      '',
      'This link is single-use and expires automatically.',
    ]
      .filter(Boolean)
      .join('\n'),
  });
}

export async function sendActivityNotification(params: {
  recipientEmails: string[];
  senderDisplayName: string;
  groupName: string;
  groupPath: string;
  relayReplyTo?: string | null;
}): Promise<{ delivered: number; skippedReason?: string }> {
  const { appUrl } = getPublicEnv();
  const baseUrl = appUrl.replace(/\/$/, '');
  const targetLink = baseUrl ? `${baseUrl}${params.groupPath}` : params.groupPath;

  let delivered = 0;
  let skippedReason: string | undefined;

  for (const email of params.recipientEmails) {
    const result = await sendSingleEmail({
      to: email,
      subject: `New update in ${params.groupName}`,
      text: [
        `${params.senderDisplayName} posted an update in ${params.groupName}.`,
        '',
        `View the thread securely: ${targetLink}`,
        '',
        'Identities and email addresses remain masked inside the workspace.',
      ].join('\n'),
      ...(params.relayReplyTo ? { replyTo: params.relayReplyTo } : {}),
    });

    if (result.sent) {
      delivered += 1;
    } else if (!skippedReason) {
      skippedReason = result.reason;
    }
  }

  return { delivered, skippedReason };
}

export async function sendAdminDigestEmail(params: {
  adminEmail: string;
  digest: AdminDigestSummary;
}): Promise<OutboundEmailResult> {
  const { appUrl } = getPublicEnv();
  const baseUrl = appUrl.replace(/\/$/, '');
  const adminUrl = baseUrl ? `${baseUrl}/admin` : '/admin';

  const slaLines =
    params.digest.slaBreachedGroups.length > 0
      ? params.digest.slaBreachedGroups.map(
          (g) =>
            `- ${g.name} (SLA ${g.slaHours}h, client waiting since ${g.awaitingReplySince})`
        )
      : ['- No SLA breaches right now'];

  return sendSingleEmail({
    to: params.adminEmail,
    subject: `Adzoho digest — ${params.digest.openTicketCount} open issues, ${params.digest.slaBreachedGroups.length} SLA alerts`,
    text: [
      'Adzoho daily admin summary',
      '',
      `Active groups: ${params.digest.activeGroupCount}`,
      `Open issues: ${params.digest.openTicketCount}`,
      `Messages unread by admin: ${params.digest.unreadByAdminCount}`,
      '',
      'SLA attention:',
      ...slaLines,
      '',
      `Open Admin Overview: ${adminUrl}`,
    ].join('\n'),
  });
}
