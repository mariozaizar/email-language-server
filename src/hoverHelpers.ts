import {
  decodeBase64ToBytes,
  decodeBytesWithCharset,
  decodeEncodedWords,
  getCharsetAtLine,
  isLikelyBinary,
} from './emailTransforms.js';
import type { Hover, Position } from './lspTypes.js';

export interface TimestampHoverResult {
  matchedText: string;
  startCol: number;
  endCol: number;
  localFormatted: string;
  relative: string;
  markdown: string;
}

export interface EncodedWordHoverResult {
  matchedText: string;
  startCol: number;
  endCol: number;
  decoded: string;
  charsets: string[];
  markdown: string;
}

export interface Base64HoverResult {
  kind: 'image' | 'text' | 'binary';
  startLine: number;
  endLine: number;
  markdown: string;
}

const RFC5322_DATE_RE =
  /\b(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),[ \t]+)?(?:0?[1-9]|[12]\d|3[01])[ \t]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[ \t]+(?:19\d{2}|20\d{2})[ \t]+(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,4})?)?(?:[ \t]+[+-](?:0\d{3}|1[0-2]\d{2}))?\b/g;

const ASCTIME_DATE_RE =
  /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[ \t]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[ \t]+[ \t0-3]?\d[ \t]+\d{2}:\d{2}:\d{2}(?:[ \t]+[A-Z]{2,5})?[ \t]+\d{4}\b/g;

const ENCODED_WORD_RUN_RE =
  /=\?[a-zA-Z0-9_.-]+(?:\*[a-zA-Z0-9_.-]+)?\?[bBqQ]\?[^?\s]*\?=(?:[ \t]+=\?[a-zA-Z0-9_.-]+(?:\*[a-zA-Z0-9_.-]+)?\?[bBqQ]\?[^?\s]*\?=)*/g;

const SINGLE_EW_META_RE = /=\?([a-zA-Z0-9_.-]+)(?:\*[a-zA-Z0-9_.-]+)?\?([bBqQ])\?[^?\s]*\?=/g;

const BASE64_LINE_RE = /^(?:[0-9A-Za-z+/]{4})+(?:[0-9A-Za-z+/]{2}==|[0-9A-Za-z+/]{3}=)?$/;
const MAX_HOVER_TEXT_LINES = 100;
const MAX_HOVER_IMAGE_BYTES = 1024 * 1024; // 1 MB cap for inline hover image

function escapeMarkdownInline(value: string): string {
  return value.replace(/```/g, '` ` `').replace(/[\r\n]+/g, ' ');
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} bytes`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Format a human-readable relative time string compared to `nowMs`.
 */
export function formatRelativeTime(targetMs: number, nowMs: number = Date.now()): string {
  const diffSec = Math.round((nowMs - targetMs) / 1000);
  const future = diffSec < 0;
  const abs = Math.abs(diffSec);

  let label: string;
  if (abs < 45) {
    return 'just now';
  } else if (abs < 3600) {
    const mins = Math.round(abs / 60);
    label = `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  } else if (abs < 86400) {
    const hrs = Math.round(abs / 3600);
    label = `${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
  } else if (abs < 86400 * 30) {
    const days = Math.round(abs / 86400);
    label = `${days} ${days === 1 ? 'day' : 'days'}`;
  } else if (abs < 86400 * 365) {
    const months = Math.round(abs / (86400 * 30));
    label = `${months} ${months === 1 ? 'month' : 'months'}`;
  } else {
    const years = Math.round(abs / (86400 * 365));
    label = `${years} ${years === 1 ? 'year' : 'years'}`;
  }

  return future ? `in ${label}` : `${label} ago`;
}

/**
 * Detect a `Date:` / `Received:` / MBOX timestamp under `character` on
 * `lineText` and return a Local + UTC + relative time hover markdown.
 */
export function buildTimestampHover(
  lineText: string,
  character: number,
  nowMs: number = Date.now()
): TimestampHoverResult | null {
  for (const regex of [RFC5322_DATE_RE, ASCTIME_DATE_RE]) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(lineText)) !== null) {
      const startCol = match.index;
      const endCol = startCol + match[0].length;
      if (character < startCol || character > endCol) {
        continue;
      }

      const parsedMs = Date.parse(match[0]);
      if (!Number.isFinite(parsedMs)) {
        continue;
      }

      const date = new Date(parsedMs);
      const localFormatted = new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZoneName: 'short',
      }).format(date);
      const relative = formatRelativeTime(parsedMs, nowMs);

      return {
        matchedText: match[0],
        startCol,
        endCol,
        localFormatted,
        relative,
        markdown: `**Local Time:** ${localFormatted} *(${relative})*`,
      };
    }
  }

  return null;
}

/**
 * Detect RFC 2047 encoded-word(s) under `character` on `lineText` and return
 * a decoded Unicode hover preview with charset/encoding metadata.
 */
export function buildEncodedWordHover(
  lineText: string,
  character: number
): EncodedWordHoverResult | null {
  if (!lineText.includes('=?')) {
    return null;
  }

  ENCODED_WORD_RUN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ENCODED_WORD_RUN_RE.exec(lineText)) !== null) {
    const startCol = match.index;
    const endCol = startCol + match[0].length;
    if (character < startCol || character > endCol) {
      continue;
    }

    const decoded = decodeEncodedWords(match[0]);
    if (decoded === match[0]) {
      continue;
    }

    const metaSet = new Set<string>();
    SINGLE_EW_META_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = SINGLE_EW_META_RE.exec(match[0])) !== null) {
      const encLabel = m[2].toUpperCase() === 'B' ? 'Base64' : 'Quoted-Printable';
      metaSet.add(`${m[1]} (${encLabel})`);
    }
    const charsets = [...metaSet];
    const safeDecoded = escapeMarkdownInline(decoded);

    return {
      matchedText: match[0],
      startCol,
      endCol,
      decoded,
      charsets,
      markdown: `**RFC 2047 Decoded:** ${safeDecoded}\n\n*Encoding: ${charsets.join(', ')}*`,
    };
  }

  return null;
}

export type Base64ImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/gif'
  | 'image/webp'
  | 'image/bmp'
  | 'image/x-icon'
  | 'image/svg+xml';

export const DEFAULT_LIBRARY_INLINE_IMAGE_FORMATS: readonly Base64ImageMime[] = [
  'image/png',
  'image/jpeg',
  'image/gif',
];

export const DEFAULT_LSP_INLINE_IMAGE_FORMATS: readonly Base64ImageMime[] = [
  'image/png',
];

interface ImageMetadata {
  mime: Base64ImageMime;
  label: string;
  width: number | null;
  height: number | null;
}

function detectImageMetadata(bytes: Uint8Array): ImageMetadata | null {
  // PNG: 8-byte signature + IHDR chunk with 4-byte BE width/height at offsets 16..24
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = bytes.length >= 24 ? view.getUint32(16, false) : null;
    const height = bytes.length >= 24 ? view.getUint32(20, false) : null;
    return { mime: 'image/png', label: 'PNG', width, height };
  }

  // GIF: "GIF8" + 2-byte LE width/height at offsets 6..10
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = bytes.length >= 10 ? view.getUint16(6, true) : null;
    const height = bytes.length >= 10 ? view.getUint16(8, true) : null;
    return { mime: 'image/gif', label: 'GIF', width, height };
  }

  // JPEG: SOI (FF D8 FF), scan markers for SOF0/SOF1/SOF2 (C0/C1/C2)
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        break;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= bytes.length) {
        break;
      }
      const marker = bytes[offset];
      offset += 1;
      if (marker === 0xd9 || marker === 0xda) {
        break; // EOI or SOS
      }
      if (offset + 2 > bytes.length) {
        break;
      }
      const segLen = view.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > bytes.length) {
        break;
      }
      if (
        (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
        offset + 7 <= bytes.length
      ) {
        const height = view.getUint16(offset + 3, false);
        const width = view.getUint16(offset + 5, false);
        return { mime: 'image/jpeg', label: 'JPEG', width, height };
      }
      offset += segLen;
    }
    return { mime: 'image/jpeg', label: 'JPEG', width: null, height: null };
  }

  // WebP: "RIFF" + 4-byte size + "WEBP" + VP8 / VP8L / VP8X chunk
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    let width: number | null = null;
    let height: number | null = null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (
      bytes.length >= 30 &&
      bytes[12] === 0x56 &&
      bytes[13] === 0x50 &&
      bytes[14] === 0x38 &&
      bytes[15] === 0x20 &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      // Lossy VP8 bitstream
      width = view.getUint16(26, true) & 0x3fff;
      height = view.getUint16(28, true) & 0x3fff;
    } else if (
      bytes.length >= 25 &&
      bytes[12] === 0x56 &&
      bytes[13] === 0x50 &&
      bytes[14] === 0x38 &&
      bytes[15] === 0x4c &&
      bytes[20] === 0x2f
    ) {
      // Lossless VP8L bitstream
      const bits = view.getUint32(21, true);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    } else if (
      bytes.length >= 30 &&
      bytes[12] === 0x56 &&
      bytes[13] === 0x50 &&
      bytes[14] === 0x38 &&
      bytes[15] === 0x58
    ) {
      // Extended VP8X header
      width = (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)) + 1;
      height = (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) + 1;
    }
    return { mime: 'image/webp', label: 'WebP', width, height };
  }

  // BMP: "BM" + 4-byte size + 4 reserved zero bytes + DIB header
  if (
    bytes.length >= 18 &&
    bytes[0] === 0x42 &&
    bytes[1] === 0x4d &&
    bytes[6] === 0x00 &&
    bytes[7] === 0x00 &&
    bytes[8] === 0x00 &&
    bytes[9] === 0x00
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const dibSize = view.getUint32(14, true);
    let width: number | null = null;
    let height: number | null = null;
    if (dibSize >= 40 && bytes.length >= 26) {
      width = Math.abs(view.getInt32(18, true));
      height = Math.abs(view.getInt32(22, true));
    } else if (dibSize === 12 && bytes.length >= 22) {
      width = view.getUint16(18, true);
      height = view.getUint16(20, true);
    }
    return { mime: 'image/bmp', label: 'BMP', width, height };
  }

  // ICO / CUR: 00 00 01 00 (ICO) or 00 00 02 00 (CUR) + uint16 LE image count >= 1
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    (bytes[2] === 0x01 || bytes[2] === 0x02) &&
    bytes[3] === 0x00
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint16(4, true);
    if (count >= 1) {
      let width: number | null = null;
      let height: number | null = null;
      if (bytes.length >= 22) {
        width = bytes[6] === 0 ? 256 : bytes[6];
        height = bytes[7] === 0 ? 256 : bytes[7];
      }
      return { mime: 'image/x-icon', label: 'ICO', width, height };
    }
  }

  // SVG: XML text starting with <svg (or <?xml / <!DOCTYPE svg followed by <svg) in the first 512 bytes
  const head = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 512)))
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (
    /^<svg(?=[\s/>])/i.test(head) ||
    ((head.startsWith('<?xml') || /^<!DOCTYPE\s+svg/i.test(head)) && /<svg(?=[\s/>])/i.test(head))
  ) {
    return { mime: 'image/svg+xml', label: 'SVG', width: null, height: null };
  }

  return null;
}

export interface Base64HoverOptions {
  /** Action label shown in oversized-image and binary payload hints. */
  saveAttachmentAction?: string;
  /**
   * Emit `![Base64 image preview](data:...)` Markdown for allowed image formats
   * under 1 MB (default: `true`). Set to `false` to disable all inline `data:`
   * image previews in hover tooltips.
   */
  inlineImages?: boolean;
  /**
   * MIME types allowed to render as inline `data:` images when `inlineImages`
   * is `true`. Defaults to `['image/png', 'image/jpeg', 'image/gif']` for
   * library callers; the LSP server defaults to `['image/png']`.
   */
  inlineImageFormats?: readonly string[];
}

/**
 * Detect a contiguous Base64 block at `lineNumber` and build either image
 * metadata (format, dimensions, size), a binary notice, or a decoded text
 * preview (first 100 lines, code-fence safe).
 */
export function buildBase64Hover(
  documentText: string,
  lineNumber: number,
  options?: Base64HoverOptions
): Base64HoverResult | null {
  const lines = documentText.replace(/\r\n/g, '\n').split('\n');
  if (lineNumber < 0 || lineNumber >= lines.length) {
    return null;
  }

  const isB64Line = (idx: number): boolean => {
    const trimmed = lines[idx].trim();
    return trimmed.length >= 16 && BASE64_LINE_RE.test(trimmed);
  };

  if (!isB64Line(lineNumber)) {
    return null;
  }

  let startLine = lineNumber;
  while (startLine > 0 && isB64Line(startLine - 1)) {
    startLine -= 1;
  }
  let endLine = lineNumber;
  while (endLine + 1 < lines.length && isB64Line(endLine + 1)) {
    endLine += 1;
  }

  const rawBlock = lines.slice(startLine, endLine + 1).join('\n');
  const bytes = decodeBase64ToBytes(rawBlock);
  if (!bytes || bytes.byteLength === 0) {
    return null;
  }

  const actionLabel = options?.saveAttachmentAction?.trim() || '**Email: Save Attachment**';
  const inlineImages = options?.inlineImages !== false;
  const allowedFormats = new Set(
    (options?.inlineImageFormats ?? DEFAULT_LIBRARY_INLINE_IMAGE_FORMATS).map((fmt) =>
      fmt.trim().toLowerCase()
    )
  );

  const img = detectImageMetadata(bytes);
  if (img) {
    const dims = img.width && img.height ? `, ${img.width}×${img.height} px` : '';
    const header = `**Base64 Image** (\`${img.mime}\`${dims}, ${formatByteSize(bytes.byteLength)})`;
    if (!inlineImages) {
      return {
        kind: 'image',
        startLine,
        endLine,
        markdown: `${header}\n\n*Use ${actionLabel} to extract it to disk, or **Email: Preview Contents in Browser** to view inline images.*`,
      };
    }
    if (!allowedFormats.has(img.mime)) {
      return {
        kind: 'image',
        startLine,
        endLine,
        markdown: `${header}\n\n*Inline hover preview is not enabled for ${img.label} images; use ${actionLabel} to extract it to disk, or **Email: Preview Contents in Browser** to view inline images.*`,
      };
    }
    if (bytes.byteLength <= MAX_HOVER_IMAGE_BYTES) {
      const cleanB64 = bytes.toString('base64');
      return {
        kind: 'image',
        startLine,
        endLine,
        markdown: `${header}\n\n![Base64 image preview](data:${img.mime};base64,${cleanB64})`,
      };
    }
    return {
      kind: 'image',
      startLine,
      endLine,
      markdown: `${header}\n\n*Image too large for inline hover; use ${actionLabel} to extract it to disk.*`,
    };
  }

  if (isLikelyBinary(bytes)) {
    return {
      kind: 'binary',
      startLine,
      endLine,
      markdown: `**Binary Base64 Payload** (${formatByteSize(bytes.byteLength)})\n\n*Use ${actionLabel} to extract this payload to disk.*`,
    };
  }

  const charset = getCharsetAtLine(documentText, startLine);
  const decoded = decodeBytesWithCharset(bytes, charset);
  const allLines = decoded.replace(/\r\n/g, '\n').split('\n');
  const truncated = allLines.length > MAX_HOVER_TEXT_LINES;
  const shownLines = allLines.slice(0, MAX_HOVER_TEXT_LINES);
  // Prevent code-fence breakouts inside untrusted Base64 text
  const safeBody = shownLines.join('\n').replace(/```/g, '` ` `');
  const suffix = truncated
    ? `\n\n*… (${allLines.length - MAX_HOVER_TEXT_LINES} more lines truncated)*`
    : '';

  return {
    kind: 'text',
    startLine,
    endLine,
    markdown: `**Decoded Base64 Preview** (${formatByteSize(bytes.byteLength)})\n\n\`\`\`text\n${safeBody}\n\`\`\`${suffix}`,
  };
}

/**
 * Compute an LSP Hover response at `position` inside `documentText`.
 * Priority: RFC 2047 encoded-word → Timestamp → Base64 block.
 */
export function buildDocumentHover(
  documentText: string,
  position: Position,
  nowMs: number = Date.now(),
  base64Options?: Base64HoverOptions
): Hover | null {
  const lines = documentText.replace(/\r\n/g, '\n').split('\n');
  const lineText = lines[position.line];
  if (lineText === undefined) {
    return null;
  }

  const ew = buildEncodedWordHover(lineText, position.character);
  if (ew) {
    return {
      contents: { kind: 'markdown', value: ew.markdown },
      range: {
        start: { line: position.line, character: ew.startCol },
        end: { line: position.line, character: ew.endCol },
      },
    };
  }

  const ts = buildTimestampHover(lineText, position.character, nowMs);
  if (ts) {
    return {
      contents: { kind: 'markdown', value: ts.markdown },
      range: {
        start: { line: position.line, character: ts.startCol },
        end: { line: position.line, character: ts.endCol },
      },
    };
  }

  const b64 = buildBase64Hover(documentText, position.line, base64Options);
  if (b64) {
    const col = Math.max(0, Math.min(position.character, lineText.length));
    return {
      contents: { kind: 'markdown', value: b64.markdown },
      range: {
        start: { line: position.line, character: col },
        end: { line: position.line, character: Math.min(lineText.length, col + 1) },
      },
    };
  }

  return null;
}
