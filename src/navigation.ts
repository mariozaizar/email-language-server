import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  computeEmailFoldingRanges,
  extractMessageIds,
  parseEmailDocument,
  type EmailMessage,
  type MimePart,
} from './emailParser.js';
import {
  CompletionItemKind,
  InsertTextFormat,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
  type FoldingRange,
  type Range,
  type SymbolInformation,
} from './lspTypes.js';

const MAX_WORKSPACE_FILES = 500;
const MAX_SCAN_BYTES = 262_144; // 256 KB cap for non-MBOX single-message files
const EMAIL_FILE_EXT_RE = /\.(?:eml|msg|mbx|mbox|mboxz)$/i;
const MBOX_FILE_EXT_RE = /\.(?:mbox|mbx|mboxz)$/i;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'target', 'dist', 'grammars']);

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Format a Date as an RFC 5322 UTC timestamp (e.g. "Wed, 16 Dec 2026 12:00:00 +0000").
 */
export function formatRfc5322Date(date: Date = new Date()): string {
  const dayName = DAYS[date.getUTCDay()];
  const day = pad2(date.getUTCDate());
  const month = MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  const hours = pad2(date.getUTCHours());
  const minutes = pad2(date.getUTCMinutes());
  const seconds = pad2(date.getUTCSeconds());
  return `${dayName}, ${day} ${month} ${year} ${hours}:${minutes}:${seconds} +0000`;
}

function getLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').split('\n');
}

function lineRange(lines: string[], startLine: number, endLine: number): Range {
  const maxLine = Math.max(0, lines.length - 1);
  const safeStart = Math.max(0, Math.min(startLine, maxLine));
  const safeEnd = Math.max(safeStart, Math.min(endLine, maxLine));
  return {
    start: { line: safeStart, character: 0 },
    end: { line: safeEnd, character: lines[safeEnd]?.length ?? 0 },
  };
}

function truncateDetail(value: string, maxLen = 80): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLen - 1)}…`;
}

function buildPartSymbol(lines: string[], part: MimePart): DocumentSymbol {
  const range = lineRange(lines, part.startLine, part.endLine);
  const selectionRange = lineRange(lines, part.startLine, part.startLine);
  const isMultipart = part.contentType.startsWith('multipart/');
  const name = part.isAttachment
    ? part.filename
      ? `Attachment: ${part.contentType} "${part.filename}"`
      : `Attachment: ${part.contentType}`
    : isMultipart
      ? `Multipart: ${part.contentType}`
      : `Part: ${part.contentType}`;
  const kind = part.isAttachment ? SymbolKind.File : SymbolKind.Module;

  const children: DocumentSymbol[] = [];
  for (const child of part.children) {
    children.push(buildPartSymbol(lines, child));
  }
  if (part.embeddedMessage) {
    children.push(...buildMessageChildren(lines, part.embeddedMessage));
  }

  return {
    name,
    kind,
    range,
    selectionRange,
    ...(children.length > 0 ? { children } : {}),
  };
}

function buildMessageChildren(lines: string[], message: EmailMessage): DocumentSymbol[] {
  const children: DocumentSymbol[] = [];

  if (message.messageId && message.messageIdLine !== null) {
    const msgIdRange = lineRange(lines, message.messageIdLine, message.messageIdLine);
    children.push({
      name: `Message-ID: ${message.messageId}`,
      kind: SymbolKind.Key,
      range: msgIdRange,
      selectionRange: msgIdRange,
    });
  }

  if (message.parts.length > 0) {
    const ctHeader = message.headers.find((h) => h.normalizedName === 'content-type');
    const mpStart = ctHeader ? ctHeader.startLine : message.bodyStartLine ?? message.startLine;
    const mpRange = lineRange(lines, mpStart, message.endLine);
    const mpSel = lineRange(lines, mpStart, mpStart);
    const partSymbols = message.parts.map((part) => buildPartSymbol(lines, part));

    if (message.contentType.startsWith('multipart/')) {
      children.push({
        name: `Multipart: ${message.contentType}`,
        kind: SymbolKind.Module,
        range: mpRange,
        selectionRange: mpSel,
        children: partSymbols,
      });
    } else {
      children.push(...partSymbols);
    }
  } else if (message.bodyStartLine !== null && message.bodyStartLine <= message.endLine) {
    const bodyRange = lineRange(lines, message.bodyStartLine, message.endLine);
    const bodySel = lineRange(lines, message.bodyStartLine, message.bodyStartLine);
    const name = message.isAttachment
      ? message.filename
        ? `Attachment: ${message.contentType} "${message.filename}"`
        : `Attachment: ${message.contentType}`
      : `Part: ${message.contentType}`;
    const kind = message.isAttachment ? SymbolKind.File : SymbolKind.Module;
    children.push({
      name,
      kind,
      range: bodyRange,
      selectionRange: bodySel,
    });
  }

  return children;
}

/**
 * Compute LSP FoldingRanges for MBOX messages, header blocks, MIME sections,
 * and Base64 payloads (enables real non-indented folding in Zed).
 */
export function buildFoldingRanges(text: string): FoldingRange[] {
  const parsed = parseEmailDocument(text);
  return computeEmailFoldingRanges(parsed).map((r) => ({
    startLine: r.start,
    endLine: r.end,
    kind: 'region',
  }));
}

/**
 * Build hierarchical LSP DocumentSymbols for `Cmd+Shift+O` outline parity
 * with `vscode-email`.
 */
export function buildDocumentSymbols(text: string): DocumentSymbol[] {
  const parsed = parseEmailDocument(text);
  if (parsed.messages.length === 0) {
    return [];
  }

  const lines = getLines(text);

  if (!parsed.isMbox && parsed.messages.length === 1) {
    return buildMessageChildren(lines, parsed.messages[0]);
  }

  return parsed.messages.map((msg) => {
    const name = msg.subject
      ? `Message ${msg.index + 1}: ${truncateDetail(msg.subject, 60)}`
      : `Message ${msg.index + 1}`;
    const detail = msg.from ? truncateDetail(msg.from, 60) : '';
    const range = lineRange(lines, msg.startLine, msg.endLine);
    const selectionRange = lineRange(lines, msg.startLine, msg.startLine);
    return {
      name,
      detail,
      kind: SymbolKind.Class,
      range,
      selectionRange,
      children: buildMessageChildren(lines, msg),
    };
  });
}

async function collectEmailFiles(rootDir: string, out: string[]): Promise<void> {
  if (out.length >= MAX_WORKSPACE_FILES) {
    return;
  }

  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (out.length >= MAX_WORKSPACE_FILES) {
      return;
    }
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) {
        continue;
      }
      await collectEmailFiles(path.join(rootDir, entry.name), out);
    } else if (entry.isFile() && EMAIL_FILE_EXT_RE.test(entry.name)) {
      out.push(path.join(rootDir, entry.name));
    }
  }
}

/**
 * Cross-file `Message-ID` lookup for LSP `workspace/symbol` (`Cmd+T`).
 */
export async function findWorkspaceMessageIds(
  workspaceRoots: string[],
  query: string
): Promise<SymbolInformation[]> {
  const normalizedQuery = query.trim().toLowerCase();
  const files: string[] = [];

  for (const rootUriOrPath of workspaceRoots) {
    let dirPath = rootUriOrPath;
    if (dirPath.startsWith('file://')) {
      try {
        dirPath = fileURLToPath(dirPath);
      } catch {
        continue;
      }
    }
    await collectEmailFiles(dirPath, files);
    if (files.length >= MAX_WORKSPACE_FILES) {
      break;
    }
  }

  const results: SymbolInformation[] = [];

  for (const filePath of files) {
    let rawBytes: Buffer;
    try {
      rawBytes = await fs.readFile(filePath);
    } catch {
      continue;
    }

    const isMbox = MBOX_FILE_EXT_RE.test(filePath);
    const slice =
      !isMbox && rawBytes.byteLength > MAX_SCAN_BYTES
        ? rawBytes.subarray(0, MAX_SCAN_BYTES)
        : rawBytes;
    const text = slice.toString('utf8');
    const entries = extractMessageIds(text);
    const uri = pathToFileURL(filePath).toString();

    for (const entry of entries) {
      const matchesQuery =
        normalizedQuery === '' || entry.messageId.toLowerCase().includes(normalizedQuery);
      if (!matchesQuery) {
        continue;
      }

      results.push({
        name: `<${entry.messageId}>`,
        kind: SymbolKind.Key,
        containerName: entry.subject ? truncateDetail(entry.subject, 60) : 'Message-ID',
        location: {
          uri,
          range: {
            start: { line: entry.line, character: 0 },
            end: { line: entry.line, character: 0 },
          },
        },
      });
    }
  }

  return results;
}

/**
 * Build dynamic email authoring template completions with live RFC 5322 UTC
 * `Date:` and unique `Message-ID:` values.
 */
export function buildTemplateCompletions(now: Date = new Date()): CompletionItem[] {
  const dateHeader = formatRfc5322Date(now);
  const messageId = `msg-${now.getTime()}`;

  return [
    {
      label: 'email-template-plain-text',
      kind: CompletionItemKind.Snippet,
      detail: 'Insert a Plain-Text Email template',
      insertTextFormat: InsertTextFormat.Snippet,
      insertText: [
        'From: Sender <${1:sender@example.com}>',
        'To: Recipient <${2:recipient@example.com}>',
        `Date: ${dateHeader}`,
        'Subject: ${3:Hello from zed-email}',
        `Message-ID: <${messageId}@example.com>`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: 8bit',
        '',
        '${0:Hello, this is a plain-text test email.}',
      ].join('\n'),
    },
    {
      label: 'email-template-html',
      kind: CompletionItemKind.Snippet,
      detail: 'Insert an HTML Email template',
      insertTextFormat: InsertTextFormat.Snippet,
      insertText: [
        'From: Sender <${1:sender@example.com}>',
        'To: Recipient <${2:recipient@example.com}>',
        `Date: ${dateHeader}`,
        'Subject: ${3:Hello from zed-email}',
        `Message-ID: <${messageId}@example.com>`,
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset="UTF-8"',
        'Content-Transfer-Encoding: 8bit',
        '',
        '<!DOCTYPE html>',
        '<html>',
        '<body>',
        '  <p>${0:Hello, this is an <strong>HTML</strong> test email.}</p>',
        '</body>',
        '</html>',
      ].join('\n'),
    },
    {
      label: 'email-template-multipart',
      kind: CompletionItemKind.Snippet,
      detail: 'Insert Multipart Email template',
      insertTextFormat: InsertTextFormat.Snippet,
      insertText: [
        'From: Sender <${1:sender@example.com}>',
        'To: Recipient <${2:recipient@example.com}>',
        `Date: ${dateHeader}`,
        'Subject: ${3:Hello from zed-email}',
        `Message-ID: <${messageId}@example.com>`,
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="mixed-boundary"',
        '',
        '--mixed-boundary',
        'Content-Type: multipart/alternative; boundary="alt-boundary"',
        '',
        '--alt-boundary',
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: 8bit',
        '',
        '${4:Hello, this is a multipart test email.}',
        '',
        '--alt-boundary',
        'Content-Type: text/html; charset="UTF-8"',
        'Content-Transfer-Encoding: 8bit',
        '',
        '<!DOCTYPE html>',
        '<html>',
        '<body>',
        '  <p>${0:Hello, this is a <strong>multipart</strong> test email.}</p>',
        '</body>',
        '</html>',
        '',
        '--alt-boundary--',
        '--mixed-boundary',
        'Content-Type: text/plain; charset="UTF-8"; name="note.txt"',
        'Content-Disposition: attachment; filename="note.txt"',
        'Content-Transfer-Encoding: base64',
        '',
        'SGVsbG8gZnJvbSBhdHRhY2htZW50IQ==',
        '--mixed-boundary--',
      ].join('\n'),
    },
  ];
}
