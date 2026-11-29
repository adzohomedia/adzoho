import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireApiUser, verifyGroupAccess } from '@/lib/data/auth';
import { isUuid, validateAttachmentUpload } from '@/lib/security/validation';
import { stripImageMetadata } from '@/lib/security/media-metadata';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `upload:${auth.ctx.userId}`,
    limit: 20,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Upload rate limit exceeded.' },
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
    return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
  }
  if (access.groupArchived) {
    return NextResponse.json({ error: 'Group is archived.' }, { status: 403 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Invalid upload payload.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'File is required.' }, { status: 400 });
  }

  const isInternalRaw = formData.get('isInternal') === 'true';
  const isInternal =
    auth.ctx.profile.role === 'client' ? false : isInternalRaw;

  const arrayBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(arrayBuffer);

  const check = validateAttachmentUpload({
    filename: file.name,
    mimeType: file.type || 'application/octet-stream',
    bytes: rawBytes,
  });

  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  // Scrub EXIF/GPS/XMP/comment metadata from uploaded photos so device location & identity never leak
  const scrubbed = stripImageMetadata(rawBytes, check.resolvedMimeType);
  const bytes = scrubbed.bytes;

  const storagePath = `groups/${groupId}/${crypto.randomUUID()}.${check.extension}`;
  const service = createServiceSupabaseClient();

  const { error: uploadErr } = await service.storage
    .from('group-attachments')
    .upload(storagePath, bytes, {
      contentType: check.resolvedMimeType,
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json(
      { error: 'Failed to store file in private bucket.' },
      { status: 500 }
    );
  }

  const { data: record, error: dbErr } = await service
    .from('attachments')
    .insert({
      group_id: groupId,
      uploaded_by: auth.ctx.userId,
      storage_path: storagePath,
      filename: check.safeFilename,
      mime_type: check.resolvedMimeType,
      size_bytes: bytes.byteLength,
      is_internal: isInternal,
    })
    .select('id, filename, mime_type, size_bytes, is_internal')
    .single();

  if (dbErr || !record) {
    await service.storage.from('group-attachments').remove([storagePath]);
    return NextResponse.json(
      { error: 'Failed to save attachment metadata.' },
      { status: 500 }
    );
  }

  await logAuditEvent(service, {
    actorId: auth.ctx.userId,
    action: 'attachment.uploaded',
    targetType: 'attachment',
    targetId: record.id as string,
    metadata: {
      groupId,
      filename: check.safeFilename,
      sizeBytes: bytes.byteLength,
      isInternal,
      metadataStripped: scrubbed.stripped,
    },
  });

  return NextResponse.json(
    {
      attachment: {
        id: record.id,
        filename: record.filename,
        mimeType: record.mime_type,
        sizeBytes: record.size_bytes,
        isInternal: record.is_internal,
      },
    },
    { status: 201 }
  );
}
