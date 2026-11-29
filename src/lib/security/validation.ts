import { z } from 'zod';

const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(128, 'Password cannot exceed 128 characters.')
  .refine((val) => /[a-z]/.test(val), 'Password needs a lowercase letter.')
  .refine((val) => /[A-Z]/.test(val), 'Password needs an uppercase letter.')
  .refine((val) => /\d/.test(val), 'Password needs at least one number.');

const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Display name is required.')
  .max(80, 'Display name must be 80 characters or fewer.')
  .refine(
    (val) => !/@/.test(val),
    'Display name cannot look like an email address.'
  );

export const setupAdminSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
  displayName: displayNameSchema,
  password: passwordSchema,
  setupSecret: z.string().min(1, 'Setup secret is required.'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
  password: z.string().min(1, 'Password is required.').max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(128),
  newPassword: passwordSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20, 'Invalid reset token.').max(200),
  email: z.string().trim().email('Enter a valid email address.').max(254),
  newPassword: passwordSchema,
});

export const createInviteSchema = z
  .object({
    role: z.enum(['employee', 'client']),
    email: z.string().trim().email('Enter a valid email address.').max(254).optional().or(z.literal('')),
    requireEmailMatch: z.boolean().default(true),
    displayName: displayNameSchema,
    nameLocked: z.boolean().default(true),
    groupId: z.string().uuid('Select a valid group.').optional().or(z.literal('')),
    expiresInDays: z.number().int().min(1).max(30).default(7),
    sendEmail: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.requireEmailMatch && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Email is required for an email-locked invite.',
      });
    }
    if (data.sendEmail && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'Email is required to dispatch an invite email.',
      });
    }
  });

export const acceptInviteSchema = z.object({
  token: z.string().min(20, 'Invalid invite token.').max(200),
  email: z.string().trim().email('Enter a valid email address.').max(254),
  displayName: displayNameSchema.optional(),
  password: passwordSchema,
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Group name must be at least 2 characters.').max(100),
  projectCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9][a-z0-9-]{1,30}$/,
      'Use 2-31 lowercase letters, numbers, or hyphens.'
    ),
  description: z.string().trim().max(500).default(''),
  slaHours: z.number().int().min(1).max(720).default(24),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  slaHours: z.number().int().min(1).max(720).optional(),
  archived: z.boolean().optional(),
});

export const groupMemberMutationSchema = z.object({
  userId: z.string().uuid('Invalid user identifier.'),
});

export const updateMemberSchema = z.object({
  displayName: displayNameSchema.optional(),
  status: z.enum(['active', 'suspended']).optional(),
  nameLocked: z.boolean().optional(),
});

export const sendMessageSchema = z
  .object({
    content: z
      .string()
      .trim()
      .max(8000, 'Message cannot exceed 8,000 characters.')
      .default(''),
    ticketId: z.string().uuid().nullable().optional(),
    isInternal: z.boolean().default(false),
    attachmentIds: z.array(z.string().uuid()).max(5).default([]),
  })
  .superRefine((data, ctx) => {
    if (data.content.length === 0 && data.attachmentIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['content'],
        message: 'Message cannot be empty without an attachment.',
      });
    }
  });

export const createTicketSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Title must be at least 2 characters.')
    .max(140, 'Title cannot exceed 140 characters.'),
  priority: z.enum(['normal', 'urgent']).default('normal'),
  initialMessage: z
    .string()
    .trim()
    .min(1, 'Describe the issue.')
    .max(8000, 'Description cannot exceed 8,000 characters.'),
  attachmentIds: z.array(z.string().uuid()).max(5).default([]),
});

export const updateTicketSchema = z.object({
  status: z.enum(['open', 'in_progress', 'waiting_client', 'resolved']).optional(),
  priority: z.enum(['normal', 'urgent']).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
});

export const INLINE_MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
]);

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  ...INLINE_MEDIA_MIME_TYPES,
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/json',
]);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

const EXT_FALLBACK_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'video/x-m4v': 'video/mp4',
  'video/avi': 'video/x-msvideo',
  'video/msvideo': 'video/x-msvideo',
};

const ALLOWED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'webm',
  'mov',
  'avi',
  'pdf',
  'txt',
  'csv',
  'zip',
  'json',
]);

const BLOCKED_EXTENSIONS = new Set([
  'svg',
  'html',
  'htm',
  'xhtml',
  'js',
  'mjs',
  'cjs',
  'ts',
  'sh',
  'bat',
  'cmd',
  'exe',
  'msi',
  'dll',
  'php',
  'py',
  'rb',
]);

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MiB
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MiB
export const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_ATTACHMENT_BYTES = MAX_VIDEO_BYTES;

function maxBytesForMime(mimeType: string): { limit: number; label: string } {
  if (mimeType.startsWith('video/')) {
    return { limit: MAX_VIDEO_BYTES, label: '50 MB' };
  }
  if (mimeType.startsWith('image/')) {
    return { limit: MAX_IMAGE_BYTES, label: '15 MB' };
  }
  return { limit: MAX_DOC_BYTES, label: '10 MB' };
}

export function sanitizeFilename(rawName: string): string {
  const base = rawName.replaceAll('\\', '/').split('/').pop() ?? 'file';
  const cleaned = base
    .replace(/[^\w.\-() ]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .trim();

  if (!cleaned) {
    return 'attachment';
  }
  return cleaned.slice(0, 140);
}

function hasMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length === 0) return false;
  switch (mimeType) {
    case 'image/png':
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
      );
    case 'image/jpeg':
      return (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      );
    case 'image/webp':
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    case 'image/gif':
      return (
        bytes.length >= 6 &&
        bytes[0] === 0x47 && // 'G'
        bytes[1] === 0x49 && // 'I'
        bytes[2] === 0x46 && // 'F'
        bytes[3] === 0x38 && // '8'
        (bytes[4] === 0x37 || bytes[4] === 0x39) && // '7' or '9'
        bytes[5] === 0x61    // 'a'
      );
    case 'video/mp4':
      // ISO Base Media ftyp box: bytes[4..7] = 'ftyp'
      return (
        bytes.length >= 8 &&
        bytes[4] === 0x66 &&
        bytes[5] === 0x74 &&
        bytes[6] === 0x79 &&
        bytes[7] === 0x70
      );
    case 'video/quicktime': {
      if (bytes.length < 8) return false;
      const box = String.fromCharCode(bytes[4]!, bytes[5]!, bytes[6]!, bytes[7]!);
      return (
        box === 'ftyp' ||
        box === 'moov' ||
        box === 'wide' ||
        box === 'mdat' ||
        box === 'free'
      );
    }
    case 'video/webm':
      // EBML magic: 0x1A 0x45 0xDF 0xA3
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x1a &&
        bytes[1] === 0x45 &&
        bytes[2] === 0xdf &&
        bytes[3] === 0xa3
      );
    case 'video/x-msvideo':
      // AVI: RIFF....AVI
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 && // 'R'
        bytes[1] === 0x49 && // 'I'
        bytes[2] === 0x46 && // 'F'
        bytes[3] === 0x46 && // 'F'
        bytes[8] === 0x41 && // 'A'
        bytes[9] === 0x56 && // 'V'
        bytes[10] === 0x49 && // 'I'
        bytes[11] === 0x20   // ' '
      );
    case 'application/pdf':
      return (
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d
      );
    case 'application/zip':
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
      );
    case 'text/plain':
    case 'text/csv':
    case 'application/json': {
      // Reject binary null-byte payloads disguised as text
      const sampleLen = Math.min(bytes.length, 4096);
      for (let i = 0; i < sampleLen; i++) {
        if (bytes[i] === 0x00) return false;
      }
      return true;
    }
    default:
      return false;
  }
}

export function validateAttachmentUpload(params: {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}): { ok: true; safeFilename: string; extension: string; resolvedMimeType: string } | { ok: false; error: string } {
  const safeFilename = sanitizeFilename(params.filename);
  const ext = safeFilename.includes('.')
    ? (safeFilename.split('.').pop() ?? '').toLowerCase()
    : '';

  if (!ext || BLOCKED_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext)) {
    return { ok: false, error: 'Unsupported file extension. Allowed: png, jpg, webp, gif, mp4, webm, mov, avi, pdf, txt, csv, zip, json.' };
  }

  let resolvedMimeType = params.mimeType.trim().toLowerCase().split(';')[0] ?? '';
  const aliasedMime = MIME_ALIASES[resolvedMimeType];
  if (aliasedMime) {
    resolvedMimeType = aliasedMime;
  }
  const fallbackMime = EXT_FALLBACK_MIME[ext];
  if (
    (!resolvedMimeType || resolvedMimeType === 'application/octet-stream') &&
    fallbackMime
  ) {
    resolvedMimeType = fallbackMime;
  }
  if (ext === 'csv' && resolvedMimeType === 'application/vnd.ms-excel') {
    resolvedMimeType = 'text/csv';
  }

  if (!ALLOWED_UPLOAD_MIME_TYPES.has(resolvedMimeType)) {
    return {
      ok: false,
      error: 'Unsupported file MIME type.',
    };
  }

  const { limit, label } = maxBytesForMime(resolvedMimeType);
  if (params.bytes.byteLength <= 0 || params.bytes.byteLength > limit) {
    return {
      ok: false,
      error: `File must be between 1 byte and ${label}.`,
    };
  }

  if (!hasMagicBytes(params.bytes, resolvedMimeType)) {
    return {
      ok: false,
      error: 'File signature does not match its declared type.',
    };
  }

  return { ok: true, safeFilename, extension: ext, resolvedMimeType };
}
