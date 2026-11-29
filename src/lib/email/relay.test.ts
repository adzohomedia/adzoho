import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import {
  extractEmailAddress,
  stripQuotedEmailReply,
  verifySvixSignature,
} from '@/lib/email/relay';

describe('Inbound email relay helpers', () => {
  it('verifies valid Resend Svix webhook signatures and rejects stale/tampered payloads', () => {
    const rawSecret = crypto.randomBytes(24).toString('base64');
    const webhookSecret = `whsec_${rawSecret}`;
    const rawBody = JSON.stringify({
      type: 'email.received',
      data: { from: 'client@acme.com', to: ['atlas@mail.example.com'], text: 'Hello' },
    });
    const svixId = 'msg_12345';
    const now = 1_795_860_000;
    const svixTimestamp = String(now);
    const sig = crypto
      .createHmac('sha256', Buffer.from(rawSecret, 'base64'))
      .update(`${svixId}.${svixTimestamp}.${rawBody}`, 'utf8')
      .digest('base64');

    expect(
      verifySvixSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        webhookSecret,
        nowSeconds: now + 30,
      })
    ).toBe(true);

    // Reject expired timestamp (> 300s)
    expect(
      verifySvixSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        webhookSecret,
        nowSeconds: now + 600,
      })
    ).toBe(false);

    // Reject tampered body
    expect(
      verifySvixSignature({
        rawBody: `${rawBody} `,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        webhookSecret,
        nowSeconds: now + 10,
      })
    ).toBe(false);
  });

  it('extracts normalized email addresses from header formats', () => {
    expect(extractEmailAddress('Jane Doe <Jane@Example.COM>')).toBe(
      'jane@example.com'
    );
    expect(extractEmailAddress('  dev@agency.io ')).toBe('dev@agency.io');
  });

  it('strips quoted reply chains while keeping the new reply', () => {
    const raw = [
      'Thanks, the checkout bug is fixed on staging now.',
      '',
      'On Sat, Nov 28, 2026 at 3:00 PM Adzoho wrote:',
      '> Previous thread message',
      '> More quoted lines',
    ].join('\n');

    expect(stripQuotedEmailReply(raw)).toBe(
      'Thanks, the checkout bug is fixed on staging now.'
    );
  });
});
