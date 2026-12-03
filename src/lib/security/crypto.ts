import crypto from 'node:crypto';

const CIPHER_PREFIX = 'enc:v1';

export function decodeKeyMaterial(rawKey: string, label: string): Buffer {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new Error(`${label} cannot be empty.`);
  }

  let buf: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    buf = Buffer.from(trimmed, 'hex');
  } else {
    buf = Buffer.from(trimmed, 'base64');
  }

  if (buf.length !== 32) {
    throw new Error(
      `${label} must decode to exactly 32 bytes (256 bits). Got ${buf.length} bytes.`
    );
  }
  return buf;
}

export function encryptText(plaintext: string, rawKey?: string): string {
  const keyStr = rawKey ?? process.env.MESSAGE_ENCRYPTION_KEY ?? '';
  const key = decodeKeyMaterial(keyStr, 'MESSAGE_ENCRYPTION_KEY');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    CIPHER_PREFIX,
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

function decryptPayloadParts(
  iv: Buffer,
  tag: Buffer,
  ciphertext: Buffer,
  key: Buffer
): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function decryptText(payload: string, rawKey?: string): string {
  const parts = payload.split(':');
  if (parts.length !== 5 || `${parts[0]}:${parts[1]}` !== CIPHER_PREFIX) {
    throw new Error('Invalid encrypted payload format.');
  }

  const iv = Buffer.from(parts[2] ?? '', 'base64url');
  const tag = Buffer.from(parts[3] ?? '', 'base64url');
  const ciphertext = Buffer.from(parts[4] ?? '', 'base64url');

  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Corrupted encryption envelope metadata.');
  }

  const keyStr = rawKey ?? process.env.MESSAGE_ENCRYPTION_KEY ?? '';
  const primaryKey = decodeKeyMaterial(keyStr, 'MESSAGE_ENCRYPTION_KEY');

  try {
    return decryptPayloadParts(iv, tag, ciphertext, primaryKey);
  } catch (primaryErr) {
    const prevKeyStr = !rawKey
      ? process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS?.trim() ?? ''
      : '';
    if (!prevKeyStr) {
      throw primaryErr;
    }

    const prevKey = decodeKeyMaterial(
      prevKeyStr,
      'MESSAGE_ENCRYPTION_KEY_PREVIOUS'
    );
    return decryptPayloadParts(iv, tag, ciphertext, prevKey);
  }
}

export interface EncryptionHealthResult {
  ok: boolean;
  primaryKeyValid: boolean;
  previousKeyConfigured: boolean;
  previousKeyValid: boolean | null;
  roundTripOk: boolean;
}

export function verifyEncryptionHealth(): EncryptionHealthResult {
  let primaryKeyValid = false;
  let roundTripOk = false;

  try {
    decodeKeyMaterial(
      process.env.MESSAGE_ENCRYPTION_KEY ?? '',
      'MESSAGE_ENCRYPTION_KEY'
    );
    primaryKeyValid = true;
    const probe = `adzoho-health-${crypto.randomBytes(8).toString('hex')}`;
    const cipher = encryptText(probe);
    roundTripOk = decryptText(cipher) === probe;
  } catch {
    primaryKeyValid = false;
    roundTripOk = false;
  }

  const prevRaw = process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS?.trim() ?? '';
  let previousKeyValid: boolean | null = null;
  if (prevRaw) {
    try {
      decodeKeyMaterial(prevRaw, 'MESSAGE_ENCRYPTION_KEY_PREVIOUS');
      previousKeyValid = true;
    } catch {
      previousKeyValid = false;
    }
  }

  return {
    ok:
      primaryKeyValid &&
      roundTripOk &&
      (previousKeyValid === null || previousKeyValid),
    primaryKeyValid,
    previousKeyConfigured: Boolean(prevRaw),
    previousKeyValid,
    roundTripOk,
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hmacSha256Hex(value: string, rawSecret?: string): string {
  const secret = rawSecret ?? process.env.INVITE_SIGNING_SECRET ?? '';
  if (!secret || secret.trim().length < 16) {
    throw new Error('INVITE_SIGNING_SECRET must be set (at least 16 chars).');
  }
  return crypto.createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

export function hmacEmail(email: string, rawSecret?: string): string {
  return hmacSha256Hex(`email:${normalizeEmail(email)}`, rawSecret);
}

export function generateInviteToken(rawSecret?: string): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hmacSha256Hex(`invite:${rawToken}`, rawSecret);
  return { rawToken, tokenHash };
}

export function hashInviteToken(rawToken: string, rawSecret?: string): string {
  return hmacSha256Hex(`invite:${rawToken}`, rawSecret);
}

export function generatePasswordResetToken(rawSecret?: string): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hmacSha256Hex(`reset:${rawToken}`, rawSecret);
  return { rawToken, tokenHash };
}

export function hashPasswordResetToken(rawToken: string, rawSecret?: string): string {
  return hmacSha256Hex(`reset:${rawToken}`, rawSecret);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b) || a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface MobileFeedClaims {
  userId: string;
  role: string;
  exp: number;
}

export function signMobileFeedToken(
  params: { userId: string; role: string; ttlSeconds?: number },
  rawSecret?: string
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 60 * 60 * 24 * 30;
  const payload = Buffer.from(
    JSON.stringify({
      uid: params.userId,
      role: params.role,
      iat: nowSec,
      exp: nowSec + ttl,
      ver: 1,
    }),
    'utf8'
  ).toString('base64url');
  const sig = hmacSha256Hex(`mobile-feed:${payload}`, rawSecret);
  return `v1.${payload}.${sig}`;
}

export function verifyMobileFeedToken(
  token: string,
  rawSecret?: string
): MobileFeedClaims | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return null;
  }
  const payloadB64 = parts[1] ?? '';
  const providedSig = parts[2] ?? '';
  if (!payloadB64 || !providedSig) {
    return null;
  }

  let expectedSig = '';
  try {
    expectedSig = hmacSha256Hex(`mobile-feed:${payloadB64}`, rawSecret);
  } catch {
    return null;
  }

  if (!timingSafeEqualHex(providedSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { uid?: unknown; role?: unknown; exp?: unknown; ver?: unknown };
    if (
      parsed.ver !== 1 ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.role !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp <= nowSec) {
      return null;
    }
    return {
      userId: parsed.uid,
      role: parsed.role,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
