import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import crypto from 'node:crypto';
import {
  decryptText,
  encryptText,
  generateInviteToken,
  generatePasswordResetToken,
  hashInviteToken,
  hashPasswordResetToken,
  hmacEmail,
  normalizeEmail,
  signMobileFeedToken,
  timingSafeEqualHex,
  verifyMobileFeedToken,
} from '@/lib/security/crypto';
import {
  isUuid,
  sanitizeFilename,
  sendMessageSchema,
  validateAttachmentUpload,
  createInviteSchema,
} from '@/lib/security/validation';
import { stripImageMetadata } from '@/lib/security/media-metadata';

const TEST_KEY = crypto.randomBytes(32).toString('base64');
const TEST_SECRET = crypto.randomBytes(32).toString('base64');

describe('AES-256-GCM encryption & tamper resistance', () => {
  it('round-trips UTF-8 message and email payloads', () => {
    const plaintext = 'Confidential client message — API key rotated at 15:40 UTC';
    const encrypted = encryptText(plaintext, TEST_KEY);

    expect(encrypted.startsWith('enc:v1:')).toBe(true);
    expect(encrypted).not.toContain('Confidential');
    expect(decryptText(encrypted, TEST_KEY)).toBe(plaintext);
  });

  it('produces unique IVs for identical plaintexts', () => {
    const a = encryptText('same payload', TEST_KEY);
    const b = encryptText('same payload', TEST_KEY);
    expect(a).not.toBe(b);
  });

  it('rejects tampered ciphertext or auth tags', () => {
    const encrypted = encryptText('sensitive body', TEST_KEY);
    const parts = encrypted.split(':');
    parts[4] = `${parts[4]?.slice(0, -2) ?? ''}AA`;
    expect(() => decryptText(parts.join(':'), TEST_KEY)).toThrow();
  });

  it('rejects invalid key lengths', () => {
    expect(() => encryptText('hello', 'short-key')).toThrow();
  });

  it('supports key rotation fallback via MESSAGE_ENCRYPTION_KEY_PREVIOUS', async () => {
    const oldKey = crypto.randomBytes(32).toString('base64');
    const newKey = crypto.randomBytes(32).toString('base64');
    const oldCipher = encryptText('legacy rotated payload', oldKey);

    const prevCurrent = process.env.MESSAGE_ENCRYPTION_KEY;
    const prevPrevious = process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS;
    try {
      process.env.MESSAGE_ENCRYPTION_KEY = newKey;
      process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS = oldKey;
      const { decryptText: runtimeDecrypt, verifyEncryptionHealth } = await import(
        '@/lib/security/crypto'
      );
      expect(runtimeDecrypt(oldCipher)).toBe('legacy rotated payload');
      const health = verifyEncryptionHealth();
      expect(health.ok).toBe(true);
      expect(health.previousKeyConfigured).toBe(true);
      expect(health.previousKeyValid).toBe(true);
    } finally {
      if (prevCurrent === undefined) {
        delete process.env.MESSAGE_ENCRYPTION_KEY;
      } else {
        process.env.MESSAGE_ENCRYPTION_KEY = prevCurrent;
      }
      if (prevPrevious === undefined) {
        delete process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS;
      } else {
        process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS = prevPrevious;
      }
    }
  });
});

describe('Invite tokens & email HMAC', () => {
  it('hashes invite tokens deterministically and never equals raw token', () => {
    const { rawToken, tokenHash } = generateInviteToken(TEST_SECRET);
    expect(rawToken.length).toBeGreaterThan(30);
    expect(tokenHash).not.toBe(rawToken);
    expect(hashInviteToken(rawToken, TEST_SECRET)).toBe(tokenHash);
    expect(timingSafeEqualHex(hashInviteToken(rawToken, TEST_SECRET), tokenHash)).toBe(
      true
    );
  });

  it('domain-separates password reset token hashes from invite token hashes', () => {
    const { rawToken, tokenHash } = generatePasswordResetToken(TEST_SECRET);
    expect(hashPasswordResetToken(rawToken, TEST_SECRET)).toBe(tokenHash);
    expect(hashInviteToken(rawToken, TEST_SECRET)).not.toBe(tokenHash);
  });

  it('normalizes email casing/whitespace before HMAC comparison', () => {
    const h1 = hmacEmail('  Alice@Client.COM ', TEST_SECRET);
    const h2 = hmacEmail('alice@client.com', TEST_SECRET);
    expect(normalizeEmail('  Alice@Client.COM ')).toBe('alice@client.com');
    expect(timingSafeEqualHex(h1, h2)).toBe(true);
  });

  it('requires email when email-locked invite is created', () => {
    const res = createInviteSchema.safeParse({
      role: 'client',
      email: '',
      requireEmailMatch: true,
      displayName: 'Client Stakeholder',
      nameLocked: true,
    });
    expect(res.success).toBe(false);
  });

  it('rejects display names shaped like email addresses', () => {
    const res = createInviteSchema.safeParse({
      role: 'employee',
      email: 'dev@agency.com',
      requireEmailMatch: true,
      displayName: 'dev@agency.com',
      nameLocked: true,
    });
    expect(res.success).toBe(false);
  });
});

describe('Attachment validation & XSS prevention', () => {
  it('accepts genuine PNG magic bytes', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const res = validateAttachmentUpload({
      filename: '../../screenshot.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.safeFilename).toBe('screenshot.png');
    }
  });

  it('rejects HTML/SVG uploads disguised or explicit', () => {
    const htmlBytes = new TextEncoder().encode('<script>alert(1)</script>');
    const svgCheck = validateAttachmentUpload({
      filename: 'diagram.svg',
      mimeType: 'image/svg+xml',
      bytes: htmlBytes,
    });
    expect(svgCheck.ok).toBe(false);

    const fakePng = validateAttachmentUpload({
      filename: 'payload.png',
      mimeType: 'image/png',
      bytes: htmlBytes,
    });
    expect(fakePng.ok).toBe(false);
  });

  it('sanitizes path traversal filenames', () => {
    expect(sanitizeFilename('../../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('..\\..\\report..pdf')).toBe('report.pdf');
  });

  it('accepts CSV files with empty browser MIME type and blocks binary disguised as CSV', () => {
    const csvRes = validateAttachmentUpload({
      filename: 'metrics.csv',
      mimeType: '',
      bytes: new TextEncoder().encode('id,status\n1,open\n'),
    });
    expect(csvRes.ok).toBe(true);
    if (csvRes.ok) {
      expect(csvRes.resolvedMimeType).toBe('text/csv');
    }

    const binaryAsCsv = validateAttachmentUpload({
      filename: 'evil.csv',
      mimeType: 'text/csv',
      bytes: new Uint8Array([0x4d, 0x5a, 0x00, 0x00]),
    });
    expect(binaryAsCsv.ok).toBe(false);
  });

  it('validates strict UUID paths', () => {
    expect(isUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });

  it('accepts valid GIF, MP4, WebM, MOV, and AVI media and rejects spoofed video files', () => {
    const gifRes = validateAttachmentUpload({
      filename: 'demo.gif',
      mimeType: 'image/gif',
      bytes: new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]),
    });
    expect(gifRes.ok).toBe(true);

    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const mp4Res = validateAttachmentUpload({
      filename: 'walkthrough.mp4',
      mimeType: 'video/mp4',
      bytes: mp4Bytes,
    });
    expect(mp4Res.ok).toBe(true);

    const webmRes = validateAttachmentUpload({
      filename: 'recording.webm',
      mimeType: 'video/webm',
      bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]),
    });
    expect(webmRes.ok).toBe(true);

    const movRes = validateAttachmentUpload({
      filename: 'iphone-clip.mov',
      mimeType: '',
      bytes: new Uint8Array([0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20]),
    });
    expect(movRes.ok).toBe(true);
    if (movRes.ok) {
      expect(movRes.resolvedMimeType).toBe('video/quicktime');
    }

    const fakeMp4 = validateAttachmentUpload({
      filename: 'xss.mp4',
      mimeType: 'video/mp4',
      bytes: new TextEncoder().encode('<script>alert(1)</script>'),
    });
    expect(fakeMp4.ok).toBe(false);
  });

  it('allows captionless media messages only when valid attachmentIds are included', () => {
    const emptyNoAtt = sendMessageSchema.safeParse({
      content: '   ',
      attachmentIds: [],
    });
    expect(emptyNoAtt.success).toBe(false);

    const captionlessMedia = sendMessageSchema.safeParse({
      content: '',
      attachmentIds: ['550e8400-e29b-41d4-a716-446655440000'],
    });
    expect(captionlessMedia.success).toBe(true);
  });

  it('strips EXIF/GPS/COM metadata from JPEG, PNG, and WebP images while preserving pixel segments', () => {
    // 1. JPEG with APP0 JFIF + APP1 EXIF/GPS + COM comment + SOS scan data
    const exifPayload = new TextEncoder().encode('Exif\0\0GPSLatitudeDeviceOwner');
    const app1Len = 2 + exifPayload.length;
    const comPayload = new TextEncoder().encode('Shot on iPhone');
    const comLen = 2 + comPayload.length;
    const jpegBytes = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46, // APP0
      0xff, 0xe1, (app1Len >> 8) & 0xff, app1Len & 0xff, ...exifPayload, // APP1 EXIF
      0xff, 0xfe, (comLen >> 8) & 0xff, comLen & 0xff, ...comPayload, // COM
      0xff, 0xda, 0x00, 0x04, 0xaa, 0xbb, 0xff, 0xd9, // SOS..EOI
    ]);
    const cleanJpeg = stripImageMetadata(jpegBytes, 'image/jpeg');
    expect(cleanJpeg.stripped).toBe(true);
    expect(cleanJpeg.removedCount).toBe(2);
    const cleanJpegText = new TextDecoder('latin1').decode(cleanJpeg.bytes);
    expect(cleanJpegText).toContain('JFIF');
    expect(cleanJpegText).not.toContain('GPSLatitude');
    expect(cleanJpegText).not.toContain('Shot on iPhone');

    // 2. PNG with IHDR + tEXt Software/Author + eXIf + IEND
    function pngChunk(type: string, data: Uint8Array): Uint8Array {
      const buf = new Uint8Array(12 + data.length);
      new DataView(buf.buffer).setUint32(0, data.length, false);
      buf[4] = type.charCodeAt(0);
      buf[5] = type.charCodeAt(1);
      buf[6] = type.charCodeAt(2);
      buf[7] = type.charCodeAt(3);
      buf.set(data, 8);
      return buf;
    }
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = pngChunk('IHDR', new Uint8Array(13));
    const tEXt = pngChunk('tEXt', new TextEncoder().encode('Author\0John Doe'));
    const eXIf = pngChunk('eXIf', new TextEncoder().encode('GPSDataHere'));
    const iend = pngChunk('IEND', new Uint8Array(0));
    const pngBytes = new Uint8Array(sig.length + ihdr.length + tEXt.length + eXIf.length + iend.length);
    let pos = 0;
    for (const part of [sig, ihdr, tEXt, eXIf, iend]) {
      pngBytes.set(part, pos);
      pos += part.length;
    }
    const cleanPng = stripImageMetadata(pngBytes, 'image/png');
    expect(cleanPng.stripped).toBe(true);
    expect(cleanPng.removedCount).toBe(2);
    const cleanPngText = new TextDecoder('latin1').decode(cleanPng.bytes);
    expect(cleanPngText).toContain('IHDR');
    expect(cleanPngText).not.toContain('John Doe');
    expect(cleanPngText).not.toContain('GPSDataHere');

    // 3. WebP with VP8X (EXIF+XMP flags 0x0C) + VP8  + EXIF chunk
    const exifData = new TextEncoder().encode('ExifLocation');
    const bodyParts = [
      // VP8X chunk (10 bytes payload, bit 0x0c set)
      new Uint8Array([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      // VP8 chunk (4 bytes payload)
      new Uint8Array([0x56, 0x50, 0x38, 0x20, 4, 0, 0, 0, 1, 2, 3, 4]),
      // EXIF chunk (12 bytes payload)
      new Uint8Array([0x45, 0x58, 0x49, 0x46, 12, 0, 0, 0, ...exifData]),
    ];
    const webpBodyLen = bodyParts.reduce((a, b) => a + b.length, 0);
    const webpBytes = new Uint8Array(12 + webpBodyLen);
    webpBytes.set(new TextEncoder().encode('RIFF'), 0);
    new DataView(webpBytes.buffer).setUint32(4, 4 + webpBodyLen, true);
    webpBytes.set(new TextEncoder().encode('WEBP'), 8);
    let wpos = 12;
    for (const p of bodyParts) {
      webpBytes.set(p, wpos);
      wpos += p.length;
    }
    const cleanWebp = stripImageMetadata(webpBytes, 'image/webp');
    expect(cleanWebp.stripped).toBe(true);
    expect(cleanWebp.removedCount).toBe(1);
    expect(cleanWebp.bytes[20]! & 0x0c).toBe(0);
    expect(new TextDecoder('latin1').decode(cleanWebp.bytes)).not.toContain('ExifLocation');
  });

  it('signs and verifies HMAC mobile notification feed tokens with expiry and tamper protection', () => {
    const token = signMobileFeedToken(
      { userId: 'user-123', role: 'admin', ttlSeconds: 300 },
      TEST_SECRET
    );
    const claims = verifyMobileFeedToken(token, TEST_SECRET);
    expect(claims).not.toBeNull();
    expect(claims?.userId).toBe('user-123');
    expect(claims?.role).toBe('admin');

    // Tampered payload rejected
    const [ver, , sig] = token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ uid: 'hacker', role: 'admin', exp: 9999999999, ver: 1 })
    ).toString('base64url');
    expect(verifyMobileFeedToken(`${ver}.${tamperedPayload}.${sig}`, TEST_SECRET)).toBeNull();

    // Wrong secret rejected
    expect(verifyMobileFeedToken(token, 'another-secret-value-at-least-16')).toBeNull();

    // Expired token rejected
    const expired = signMobileFeedToken(
      { userId: 'user-123', role: 'admin', ttlSeconds: -10 },
      TEST_SECRET
    );
    expect(verifyMobileFeedToken(expired, TEST_SECRET)).toBeNull();
  });
});
