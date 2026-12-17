import { anonymizeEmailDocument } from './anonymizer.js';
import {
  CMD_GENERATE_DELIVERY_REPORT,
  CMD_PREVIEW_IN_BROWSER,
  CMD_SAVE_ATTACHMENT,
} from './commands.js';
import { parseEmailDocument } from './emailParser.js';
import {
  decodeBase64Text,
  decodeEncodedWords,
  decodeQuotedPrintableText,
  encodeBase64Text,
  encodeQuotedPrintableText,
  extractAttachmentFromDocument,
  getCharsetAtLine,
} from './emailTransforms.js';
import type { CodeAction, Range } from './lspTypes.js';

const BASE64_LINE_RE = /^[A-Za-z0-9+/]+={0,2}$/;

function isEmptyRange(range: Range): boolean {
  return (
    range.start.line === range.end.line && range.start.character === range.end.character
  );
}

function getLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').split('\n');
}

function sliceRange(lines: string[], range: Range): string {
  const startLine = Math.max(0, Math.min(range.start.line, lines.length - 1));
  const endLine = Math.max(startLine, Math.min(range.end.line, lines.length - 1));
  if (startLine === endLine) {
    return lines[startLine].slice(range.start.character, range.end.character);
  }
  const out: string[] = [lines[startLine].slice(range.start.character)];
  for (let i = startLine + 1; i < endLine; i += 1) {
    out.push(lines[i]);
  }
  out.push(lines[endLine].slice(0, range.end.character));
  return out.join('\n');
}

function fullLineRange(lines: string[], line: number): Range {
  const safe = Math.max(0, Math.min(line, lines.length - 1));
  return {
    start: { line: safe, character: 0 },
    end: { line: safe, character: lines[safe]?.length ?? 0 },
  };
}

function expandBase64Range(lines: string[], range: Range): Range {
  if (!isEmptyRange(range)) {
    return range;
  }
  const line = Math.max(0, Math.min(range.start.line, lines.length - 1));
  const isB64 = (idx: number): boolean => {
    const txt = (lines[idx] ?? '').trim();
    return txt.length >= 4 && BASE64_LINE_RE.test(txt);
  };

  if (!isB64(line)) {
    return fullLineRange(lines, line);
  }

  let startLine = line;
  while (startLine > 0 && isB64(startLine - 1)) {
    startLine -= 1;
  }
  let endLine = line;
  while (endLine + 1 < lines.length && isB64(endLine + 1)) {
    endLine += 1;
  }

  return {
    start: { line: startLine, character: 0 },
    end: { line: endLine, character: lines[endLine]?.length ?? 0 },
  };
}

function expandQuotedPrintableRange(lines: string[], range: Range): Range {
  if (!isEmptyRange(range)) {
    return range;
  }
  let startLine = Math.max(0, Math.min(range.start.line, lines.length - 1));
  while (startLine > 0 && (lines[startLine - 1] ?? '').trimEnd().endsWith('=')) {
    startLine -= 1;
  }
  let endLine = Math.max(0, Math.min(range.start.line, lines.length - 1));
  while (endLine + 1 < lines.length && (lines[endLine] ?? '').trimEnd().endsWith('=')) {
    endLine += 1;
  }
  return {
    start: { line: startLine, character: 0 },
    end: { line: endLine, character: lines[endLine]?.length ?? 0 },
  };
}

function makeEditAction(
  title: string,
  uri: string,
  range: Range,
  newText: string,
  kind = 'refactor.rewrite'
): CodeAction {
  return {
    title,
    kind,
    edit: {
      changes: {
        [uri]: [{ range, newText }],
      },
    },
  };
}

/**
 * Compute context-aware LSP Code Actions for in-place Base64, Quoted-Printable,
 * and RFC 2047 Encoded-Words transforms.
 */
export function buildCodeActions(
  uri: string,
  documentText: string,
  range: Range
): CodeAction[] {
  const lines = getLines(documentText);
  if (lines.length === 0) {
    return [];
  }

  const actions: CodeAction[] = [];
  const empty = isEmptyRange(range);
  const effectiveRange = empty ? fullLineRange(lines, range.start.line) : range;
  const effectiveText = sliceRange(lines, effectiveRange);

  // 1. Decode RFC 2047 Encoded-Words (when encoded-words are present)
  if (effectiveText.includes('=?')) {
    const decodedEw = decodeEncodedWords(effectiveText);
    if (decodedEw !== effectiveText) {
      actions.push(
        makeEditAction('Email: Decode Encoded-Words', uri, effectiveRange, decodedEw)
      );
    }
  }

  // 2. Decode Base64 (with contiguous block expansion and binary safeguard)
  const b64Range = expandBase64Range(lines, range);
  const b64Raw = sliceRange(lines, b64Range);
  const b64Charset = getCharsetAtLine(documentText, b64Range.start.line);
  const b64Decoded = decodeBase64Text(b64Raw, b64Charset);
  if (b64Decoded.ok && b64Decoded.text !== b64Raw) {
    actions.push(
      makeEditAction('Email: Decode Base64', uri, b64Range, b64Decoded.text)
    );
  }

  // 3. Decode Quoted-Printable (with soft-wrap expansion, charset & binary safeguard)
  const qpRange = expandQuotedPrintableRange(lines, range);
  const qpRaw = sliceRange(lines, qpRange);
  const qpCharset = getCharsetAtLine(documentText, qpRange.start.line);
  const qpDecoded = decodeQuotedPrintableText(qpRaw, qpCharset);
  if (qpDecoded.ok) {
    actions.push(
      makeEditAction('Email: Decode Quoted-Printable', uri, qpRange, qpDecoded.text)
    );
  }

  // 4. Encode Base64 & Encode Quoted-Printable (when target text is non-empty)
  if (effectiveText.length > 0) {
    actions.push(
      makeEditAction(
        'Email: Encode Base64',
        uri,
        effectiveRange,
        encodeBase64Text(effectiveText)
      )
    );
    actions.push(
      makeEditAction(
        'Email: Encode Quoted-Printable',
        uri,
        effectiveRange,
        encodeQuotedPrintableText(effectiveText)
      )
    );
  }

  // 5. Save Attachment (when cursor/selection is on an attachment or extractable payload)
  const selectedText = empty ? undefined : effectiveText;
  const attachment = extractAttachmentFromDocument(documentText, range.start.line, selectedText);
  if (attachment) {
    actions.push({
      title: `Email: Save Attachment ("${attachment.filename}")`,
      kind: 'source',
      command: {
        title: `Email: Save Attachment ("${attachment.filename}")`,
        command: CMD_SAVE_ATTACHMENT,
        arguments: [uri, range],
      },
    });
  }

  // 6. See Delivery Report (when the email contains Received: headers)
  const parsed = parseEmailDocument(documentText);
  const firstMsg = parsed.messages[0];
  const hasReceived = firstMsg?.headers.some((h) => h.normalizedName === 'received') ?? false;
  if (hasReceived) {
    actions.push({
      title: 'Email: See Delivery Report',
      kind: 'source',
      command: {
        title: 'Email: See Delivery Report',
        command: CMD_GENERATE_DELIVERY_REPORT,
        arguments: [uri],
      },
    });
  }

  // 7. Anonymize Email Addresses (selection or full document, direct WorkspaceEdit)
  const anonRange: Range = empty
    ? {
        start: { line: 0, character: 0 },
        end: { line: lines.length - 1, character: lines[lines.length - 1]?.length ?? 0 },
      }
    : range;
  const anonSource = empty ? documentText : effectiveText;
  const anonResult = anonymizeEmailDocument(anonSource);
  if (anonResult.stats.addresses > 0 && anonResult.text !== anonSource) {
    actions.push(
      makeEditAction('Email: Anonymize Email Addresses', uri, anonRange, anonResult.text, 'source')
    );
  }

  // 8. Preview Contents in Browser (sanitized HTML with cid: inline images)
  if (firstMsg) {
    actions.push({
      title: 'Email: Preview Contents in Browser',
      kind: 'source',
      command: {
        title: 'Email: Preview Contents in Browser',
        command: CMD_PREVIEW_IN_BROWSER,
        arguments: [uri],
      },
    });
  }

  return actions;
}
