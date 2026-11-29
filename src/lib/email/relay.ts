import crypto from 'node:crypto';
import { timingSafeEqualHex } from '@/lib/security/crypto';

/**
 * Verifies Svix webhook signatures (used by Resend Inbound webhooks).
 */
export function verifySvixSignature(params: {
  rawBody: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
  webhookSecret: string;
  nowSeconds?: number;
}): boolean {
  if (!params.svixId || !params.svixTimestamp || !params.svixSignature || !params.webhookSecret) {
    return false;
  }

  const ts = Number(params.svixTimestamp);
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 300) {
    return false;
  }

  const rawSecret = params.webhookSecret.startsWith('whsec_')
    ? params.webhookSecret.slice('whsec_'.length)
    : params.webhookSecret;

  let keyBytes: Buffer;
  try {
    keyBytes = Buffer.from(rawSecret, 'base64');
  } catch {
    return false;
  }
  if (keyBytes.length === 0) return false;

  const signedContent = `${params.svixId}.${params.svixTimestamp}.${params.rawBody}`;
  const expectedHex = crypto
    .createHmac('sha256', keyBytes)
    .update(signedContent, 'utf8')
    .digest('hex');

  const signatures = params.svixSignature.split(/\s+/);
  for (const sigEntry of signatures) {
    const [version, b64Sig] = sigEntry.split(',');
    if (version !== 'v1' || !b64Sig) continue;
    try {
      const providedHex = Buffer.from(b64Sig, 'base64').toString('hex');
      if (timingSafeEqualHex(expectedHex, providedHex)) {
        return true;
      }
    } catch {
      continue;
    }
  }

  return false;
}

/**
 * Extracts clean email address from formats like `"Alice <alice@example.com>"` or `"alice@example.com"`.
 */
export function extractEmailAddress(raw: string): string {
  const match = raw.match(/<([^<>\s]+@[^<>\s]+)>/);
  const candidate = match?.[1] ?? raw.trim();
  return candidate.toLowerCase();
}

/**
 * Strips common quoted email reply chains so relayed messages remain concise inside threads.
 */
export function stripQuotedEmailReply(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (
      /^On .+ wrote:$/i.test(trimmed) ||
      /^-{2,}\s*Original Message\s*-{2,}$/i.test(trimmed) ||
      /^From:\s.+$/i.test(trimmed)
    ) {
      break;
    }
    if (trimmed.startsWith('>')) {
      continue;
    }
    kept.push(line);
  }

  const cleaned = kept.join('\n').trim();
  return cleaned || text.trim();
}
