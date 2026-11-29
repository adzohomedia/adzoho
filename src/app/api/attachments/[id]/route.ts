import { NextResponse } from 'next/server';
import { requireApiUser, verifyGroupAccess } from '@/lib/data/auth';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { INLINE_MEDIA_MIME_TYPES, isUuid } from '@/lib/security/validation';

function parseByteRange(
  rangeHeader: string | null,
  totalLength: number
): { start: number; end: number } | 'invalid' | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice('bytes='.length).split(',')[0]?.trim() ?? '';
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return 'invalid';

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';

  let start: number;
  let end: number;

  if (!rawStart && rawEnd) {
    const suffix = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid';
    start = Math.max(0, totalLength - suffix);
    end = totalLength - 1;
  } else {
    start = Number.parseInt(rawStart!, 10);
    end = rawEnd ? Number.parseInt(rawEnd, 10) : totalLength - 1;
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= totalLength ||
      end < start
    ) {
      return 'invalid';
    }
    end = Math.min(end, totalLength - 1);
  }

  return { start, end };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(['admin', 'employee', 'client']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit({
    key: `att-dl:${auth.ctx.userId}`,
    limit: 120,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Download rate limit exceeded.' }, { status: 429 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: 'Invalid attachment ID.' }, { status: 400 });
  }
  const service = createServiceSupabaseClient();

  const { data: att } = await service
    .from('attachments')
    .select('id, group_id, storage_path, filename, mime_type, is_internal')
    .eq('id', id)
    .maybeSingle();

  if (!att) {
    return NextResponse.json({ error: 'Attachment not found.' }, { status: 404 });
  }

  if (att.is_internal && auth.ctx.profile.role === 'client') {
    return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
  }

  const access = await verifyGroupAccess({
    userId: auth.ctx.userId,
    role: auth.ctx.profile.role,
    groupId: att.group_id as string,
  });

  if (!access.allowed) {
    return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
  }

  const { data: blob, error } = await service.storage
    .from('group-attachments')
    .download(att.storage_path as string);

  if (error || !blob) {
    return NextResponse.json({ error: 'File unavailable.' }, { status: 404 });
  }

  const reqUrl = new URL(request.url);
  const wantsInline = reqUrl.searchParams.get('inline') === '1';
  const mimeType = String(att.mime_type);
  // Only permit inline rendering for safe raster images & video formats; never SVG/HTML/PDF/JS
  const dispositionType =
    wantsInline && INLINE_MEDIA_MIME_TYPES.has(mimeType) ? 'inline' : 'attachment';

  const safeDownloadName = String(att.filename).replace(/["\r\n]/g, '_');
  const fullBuffer = await blob.arrayBuffer();
  const totalLength = fullBuffer.byteLength;

  const baseHeaders: Record<string, string> = {
    'Content-Type': mimeType,
    'Content-Disposition': `${dispositionType}; filename="${safeDownloadName}"`,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'none'; script-src 'none'; object-src 'none'",
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Cache-Control': 'private, no-store',
  };

  const range = parseByteRange(request.headers.get('range'), totalLength);
  if (range === 'invalid') {
    return new NextResponse(null, {
      status: 416,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes */${totalLength}`,
      },
    });
  }

  if (range && totalLength > 0) {
    const chunk = fullBuffer.slice(range.start, range.end + 1);
    return new NextResponse(chunk, {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Length': String(chunk.byteLength),
        'Content-Range': `bytes ${range.start}-${range.end}/${totalLength}`,
      },
    });
  }

  return new NextResponse(fullBuffer, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(totalLength),
    },
  });
}
