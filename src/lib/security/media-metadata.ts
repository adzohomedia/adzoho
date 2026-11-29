import 'server-only';

export interface MetadataStripResult {
  bytes: Uint8Array;
  stripped: boolean;
  removedCount: number;
}

const PNG_META_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

// Strip EXIF, GPS, XMP, IPTC, and comment segments from JPEG images while keeping SOF/SOS pixel stream & ICC color intact.
function stripJpegMetadata(bytes: Uint8Array): MetadataStripResult {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { bytes, stripped: false, removedCount: 0 };
  }

  const out: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let removedCount = 0;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return { bytes, stripped: false, removedCount: 0 };
    }

    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset]!;
    offset += 1;

    // Start of Scan (0xDA) or End of Image (0xD9): copy remainder of compressed scan stream verbatim
    if (marker === 0xda) {
      out.push(new Uint8Array([0xff, marker]), bytes.subarray(offset));
      return { bytes: concatChunks(out), stripped: removedCount > 0, removedCount };
    }
    if (marker === 0xd9) {
      out.push(new Uint8Array([0xff, marker]));
      return { bytes: concatChunks(out), stripped: removedCount > 0, removedCount };
    }

    // Standalone markers without length (RST0-RST7, TEM)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(new Uint8Array([0xff, marker]));
      continue;
    }

    if (offset + 1 >= bytes.length) {
      return { bytes, stripped: false, removedCount: 0 };
    }

    const segmentLen = (bytes[offset]! << 8) | bytes[offset + 1]!;
    const segmentEnd = offset + segmentLen;
    if (segmentLen < 2 || segmentEnd > bytes.length) {
      return { bytes, stripped: false, removedCount: 0 };
    }

    // Remove APP1 (EXIF/XMP), APP12 (PictureInfo/Ducky), APP13 (IPTC/Photoshop), and COM (0xFE)
    const shouldDrop =
      marker === 0xe1 || marker === 0xec || marker === 0xed || marker === 0xfe;

    if (shouldDrop) {
      removedCount += 1;
    } else {
      out.push(new Uint8Array([0xff, marker]), bytes.subarray(offset, segmentEnd));
    }
    offset = segmentEnd;
  }

  return { bytes: concatChunks(out), stripped: removedCount > 0, removedCount };
}

// Strip eXIf, tEXt, zTXt, iTXt, and tIME chunks from PNG files cleanly.
function stripPngMetadata(bytes: Uint8Array): MetadataStripResult {
  if (bytes.length < 16) {
    return { bytes, stripped: false, removedCount: 0 };
  }

  const out: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  let removedCount = 0;

  while (offset + 12 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
    const dataLen = view.getUint32(0, false);
    const chunkTotal = 12 + dataLen;
    if (dataLen < 0 || offset + chunkTotal > bytes.length) {
      return { bytes, stripped: false, removedCount: 0 };
    }

    const chunkType = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!
    );

    if (PNG_META_CHUNKS.has(chunkType)) {
      removedCount += 1;
    } else {
      out.push(bytes.subarray(offset, offset + chunkTotal));
    }

    offset += chunkTotal;
    if (chunkType === 'IEND') break;
  }

  if (removedCount === 0) {
    return { bytes, stripped: false, removedCount: 0 };
  }
  return { bytes: concatChunks(out), stripped: true, removedCount };
}

// Strip EXIF and XMP RIFF chunks from WebP containers cleanly while updating RIFF length & VP8X flags.
function stripWebpMetadata(bytes: Uint8Array): MetadataStripResult {
  if (bytes.length < 20) {
    return { bytes, stripped: false, removedCount: 0 };
  }

  const subchunks: Uint8Array[] = [];
  let offset = 12;
  let removedCount = 0;

  while (offset + 8 <= bytes.length) {
    const fourCc = String.fromCharCode(
      bytes[offset]!,
      bytes[offset + 1]!,
      bytes[offset + 2]!,
      bytes[offset + 3]!
    );
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4);
    const payloadSize = view.getUint32(0, true);
    const paddedSize = payloadSize + (payloadSize % 2);
    const chunkEnd = offset + 8 + paddedSize;
    if (chunkEnd > bytes.length) {
      return { bytes, stripped: false, removedCount: 0 };
    }

    if (fourCc === 'EXIF' || fourCc === 'XMP ') {
      removedCount += 1;
    } else if (fourCc === 'VP8X' && payloadSize >= 1) {
      const clone = bytes.slice(offset, chunkEnd);
      // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) feature flags in VP8X header
      clone[8] = clone[8]! & ~0x0c;
      subchunks.push(clone);
    } else {
      subchunks.push(bytes.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;
  }

  if (removedCount === 0) {
    return { bytes, stripped: false, removedCount: 0 };
  }

  const body = concatChunks(subchunks);
  const header = new Uint8Array(12);
  header.set(bytes.subarray(0, 12));
  const riffSize = 4 + body.byteLength;
  new DataView(header.buffer).setUint32(4, riffSize, true);
  return { bytes: concatChunks([header, body]), stripped: true, removedCount };
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const result = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.byteLength;
  }
  return result;
}

/** Strips embedded EXIF, GPS location, XMP, and text metadata from raster images before storage. */
export function stripImageMetadata(
  bytes: Uint8Array,
  mimeType: string
): MetadataStripResult {
  switch (mimeType) {
    case 'image/jpeg':
      return stripJpegMetadata(bytes);
    case 'image/png':
      return stripPngMetadata(bytes);
    case 'image/webp':
      return stripWebpMetadata(bytes);
    default:
      return { bytes, stripped: false, removedCount: 0 };
  }
}
