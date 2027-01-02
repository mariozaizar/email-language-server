import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as process from 'node:process';
import * as readline from 'node:readline';
import { anonymizeEmailDocument } from './anonymizer.js';
import { resolveUniqueFilePath } from './commands.js';
import { generateDeliveryReportMarkdown, parseDeliveryRoute } from './deliveryReport.js';
import { parseEmailDocument, type EmailMessage, type MimePart } from './emailParser.js';
import {
  decodeBase64Text,
  decodeEncodedWords,
  decodeQuotedPrintableText,
  extractAttachmentFromDocument,
  isLikelyBinary,
} from './emailTransforms.js';
import { extractEmailPreviewData } from './previewHtml.js';

const SERVER_NAME = 'email-mcp-server';
const SERVER_VERSION = '0.4.2';
const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const MAX_EMAIL_BYTES = 50 * 1024 * 1024; // 50 MB guardrail

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const TOOLS: McpToolDefinition[] = [
  {
    name: 'parse_email',
    description:
      'Parse a raw RFC 5322 / MIME / MBOX email file or string into structured JSON: decoded headers, Message-ID, MIME part tree, line ranges, and attachment inventory.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Path to a local .eml, .mbox, .mbx, .mboxz, or .msg file.',
        },
        content: {
          type: 'string',
          description: 'Raw RFC 5322 / MIME / MBOX email text (alternative to file_path).',
        },
        include_headers: {
          type: 'boolean',
          description: 'Include all parsed top-level headers in the output (default: true).',
        },
      },
    },
  },
  {
    name: 'delivery_report',
    description:
      'Trace Received: header hops in an email to analyze mail routing, hop delays, clock skew, and TLS/protocol usage. Returns a Markdown report with Mermaid diagrams or structured JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Path to a local email file.',
        },
        content: {
          type: 'string',
          description: 'Raw email text (alternative to file_path).',
        },
        format: {
          type: 'string',
          enum: ['markdown', 'json'],
          description: 'Output format: "markdown" (default, includes Mermaid charts) or "json".',
        },
      },
    },
  },
  {
    name: 'anonymize_email',
    description:
      'Consistently replace unique email addresses and display names (including RFC 2047 encoded-words and body mentions) with synthetic identities while preserving MIME boundaries, Base64 payloads, and system role addresses.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Path to a local email file.',
        },
        content: {
          type: 'string',
          description: 'Raw email text (alternative to file_path).',
        },
        output_dir: {
          type: 'string',
          description:
            'Optional directory to write the anonymized copy to (non-clobbering). If omitted, returns the anonymized text directly.',
        },
      },
    },
  },
  {
    name: 'decode_mime',
    description:
      'Decode RFC 2047 encoded-words (=?charset?B|Q?...?=), Base64 text, or Quoted-Printable text with charset awareness and binary safeguards.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'The encoded text to decode.',
        },
        encoding: {
          type: 'string',
          enum: ['encoded-words', 'base64', 'quoted-printable'],
          description: 'Decoding mode (default: "encoded-words").',
        },
        charset: {
          type: 'string',
          description: 'Optional MIME charset for base64 or quoted-printable (default: "utf-8").',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'extract_attachment',
    description:
      'Inspect or safely extract a MIME attachment from an email by 0-based line number or 0-based attachment index. Sanitizes filenames to prevent path traversal and never overwrites existing files.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Path to a local email file.',
        },
        content: {
          type: 'string',
          description: 'Raw email text (alternative to file_path).',
        },
        line: {
          type: 'integer',
          description: '0-based line number inside the target MIME part.',
        },
        attachment_index: {
          type: 'integer',
          description: '0-based index of the attachment part (default: 0 if line is omitted).',
        },
        output_dir: {
          type: 'string',
          description:
            'Optional directory to save the extracted attachment to. If omitted, returns metadata (and UTF-8 preview for text attachments) without writing to disk.',
        },
      },
    },
  },
  {
    name: 'preview_email',
    description:
      'Extract sanitized preview metadata (subject, from, to, cc, date, attachments) and sanitized HTML body (scripts, iframes, objects, event handlers, and javascript: URLs stripped) from an email.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Path to a local email file.',
        },
        content: {
          type: 'string',
          description: 'Raw email text (alternative to file_path).',
        },
      },
    },
  },
];

function sendMessage(payload: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function sendResult(id: string | number | null, result: unknown): void {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id: string | number | null, code: number, message: string): void {
  sendMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

async function loadEmailContent(args: Record<string, unknown>): Promise<{
  text: string;
  sourceName: string;
}> {
  const filePath = typeof args.file_path === 'string' ? args.file_path.trim() : '';
  const content = typeof args.content === 'string' ? args.content : '';

  if (filePath) {
    const stat = await fs.stat(filePath);
    if (stat.size > MAX_EMAIL_BYTES) {
      throw new Error(
        `File exceeds ${MAX_EMAIL_BYTES} byte limit (${stat.size} bytes): ${filePath}`
      );
    }
    const text = await fs.readFile(filePath, 'utf8');
    return { text, sourceName: path.basename(filePath) };
  }

  if (content) {
    if (Buffer.byteLength(content, 'utf8') > MAX_EMAIL_BYTES) {
      throw new Error(`Content exceeds ${MAX_EMAIL_BYTES} byte limit.`);
    }
    return { text: content, sourceName: 'message.eml' };
  }

  throw new Error('Provide either "file_path" or "content".');
}

interface SummarizedPart {
  contentType: string;
  filename: string | null;
  isAttachment: boolean;
  startLine: number;
  endLine: number;
  headerStartLine: number;
  headerEndLine: number;
  bodyStartLine: number | null;
  children: SummarizedPart[];
}

function summarizePart(part: MimePart): SummarizedPart {
  return {
    contentType: part.contentType,
    filename: part.filename ? decodeEncodedWords(part.filename) : null,
    isAttachment: part.isAttachment,
    startLine: part.startLine,
    endLine: part.endLine,
    headerStartLine: part.headerStartLine,
    headerEndLine: part.headerEndLine,
    bodyStartLine: part.bodyStartLine,
    children: part.children.map(summarizePart),
  };
}

function collectAttachments(parts: MimePart[], out: MimePart[] = []): MimePart[] {
  for (const part of parts) {
    if (part.isAttachment && !part.contentType.startsWith('multipart/')) {
      out.push(part);
    }
    if (part.children.length > 0) {
      collectAttachments(part.children, out);
    }
    if (part.embeddedMessage) {
      collectAttachments(part.embeddedMessage.parts, out);
    }
  }
  return out;
}

function summarizeMessage(msg: EmailMessage, includeHeaders: boolean): Record<string, unknown> {
  const attachments = collectAttachments(msg.parts).map((part, idx) => ({
    index: idx,
    filename: part.filename ? decodeEncodedWords(part.filename) : null,
    contentType: part.contentType,
    startLine: part.startLine,
    endLine: part.endLine,
  }));

  const summary: Record<string, unknown> = {
    index: msg.index,
    subject: msg.subject ? decodeEncodedWords(msg.subject) : null,
    from: msg.from ? decodeEncodedWords(msg.from) : null,
    messageId: msg.messageId,
    contentType: msg.contentType,
    startLine: msg.startLine,
    endLine: msg.endLine,
    attachments,
    parts: msg.parts.map(summarizePart),
  };

  if (includeHeaders) {
    summary.headers = msg.headers.map((h) => ({
      name: h.name,
      value: decodeEncodedWords(h.value),
      startLine: h.startLine,
      endLine: h.endLine,
    }));
  }

  return summary;
}

async function handleToolCall(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  try {
    switch (name) {
      case 'parse_email': {
        const { text } = await loadEmailContent(args);
        const includeHeaders = args.include_headers !== false;
        const parsed = parseEmailDocument(text);
        const payload = {
          isMbox: parsed.isMbox,
          messageCount: parsed.messages.length,
          messages: parsed.messages.map((m) => summarizeMessage(m, includeHeaders)),
        };
        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      }

      case 'delivery_report': {
        const { text } = await loadEmailContent(args);
        const format = args.format === 'json' ? 'json' : 'markdown';
        if (format === 'json') {
          const route = parseDeliveryRoute(text);
          return {
            content: [{ type: 'text', text: JSON.stringify(route, null, 2) }],
          };
        }
        const markdown = generateDeliveryReportMarkdown(text);
        return {
          content: [{ type: 'text', text: markdown }],
        };
      }

      case 'anonymize_email': {
        const { text, sourceName } = await loadEmailContent(args);
        const result = anonymizeEmailDocument(text);
        const outputDir = typeof args.output_dir === 'string' ? args.output_dir.trim() : '';
        if (outputDir) {
          await fs.mkdir(outputDir, { recursive: true });
          const ext = path.extname(sourceName) || '.eml';
          const stem = path.basename(sourceName, ext);
          const targetPath = await resolveUniqueFilePath(outputDir, `${stem}.anonymized${ext}`);
          await fs.writeFile(targetPath, result.text, 'utf8');
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    savedPath: targetPath,
                    stats: result.stats,
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  stats: result.stats,
                  text: result.text,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'decode_mime': {
        const input = typeof args.text === 'string' ? args.text : '';
        if (!input) {
          throw new Error('Parameter "text" is required.');
        }
        const encoding =
          typeof args.encoding === 'string' ? args.encoding.trim().toLowerCase() : 'encoded-words';
        const charset =
          typeof args.charset === 'string' && args.charset.trim() ? args.charset.trim() : 'utf-8';

        if (encoding === 'encoded-words') {
          return {
            content: [{ type: 'text', text: decodeEncodedWords(input) }],
          };
        }
        if (encoding === 'base64') {
          const decoded = decodeBase64Text(input, charset);
          if (!decoded.ok) {
            return {
              isError: true,
              content: [
                { type: 'text', text: `Failed to decode Base64 text (${decoded.reason ?? 'error'}).` },
              ],
            };
          }
          return { content: [{ type: 'text', text: decoded.text }] };
        }
        if (encoding === 'quoted-printable') {
          const decoded = decodeQuotedPrintableText(input, charset);
          return {
            content: [
              {
                type: 'text',
                text: decoded.ok ? decoded.text : input,
              },
            ],
          };
        }

        throw new Error(`Unsupported encoding "${encoding}".`);
      }

      case 'extract_attachment': {
        const { text } = await loadEmailContent(args);
        let cursorLine: number;

        if (typeof args.line === 'number' && Number.isInteger(args.line) && args.line >= 0) {
          cursorLine = args.line;
        } else {
          const parsed = parseEmailDocument(text);
          const allAttachments: MimePart[] = [];
          for (const msg of parsed.messages) {
            collectAttachments(msg.parts, allAttachments);
          }
          const idx =
            typeof args.attachment_index === 'number' && Number.isInteger(args.attachment_index)
              ? args.attachment_index
              : 0;
          if (idx < 0 || idx >= allAttachments.length) {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Attachment index ${idx} not found (total attachments: ${allAttachments.length}).`,
                },
              ],
            };
          }
          cursorLine = allAttachments[idx].startLine;
        }

        const extracted = extractAttachmentFromDocument(text, cursorLine);
        if (!extracted) {
          return {
            isError: true,
            content: [{ type: 'text', text: `No attachment payload found at line ${cursorLine}.` }],
          };
        }

        const outputDir = typeof args.output_dir === 'string' ? args.output_dir.trim() : '';
        const binary = isLikelyBinary(extracted.bytes);
        const resultPayload: Record<string, unknown> = {
          filename: extracted.filename,
          contentType: extracted.contentType,
          byteLength: extracted.bytes.byteLength,
          isBinary: binary,
        };

        if (outputDir) {
          await fs.mkdir(outputDir, { recursive: true });
          const targetPath = await resolveUniqueFilePath(outputDir, extracted.filename);
          await fs.writeFile(targetPath, extracted.bytes);
          resultPayload.savedPath = targetPath;
        } else if (!binary) {
          const preview = extracted.bytes.toString('utf8');
          resultPayload.textPreview =
            preview.length > 4096 ? `${preview.slice(0, 4096)}\n…[truncated]` : preview;
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(resultPayload, null, 2) }],
        };
      }

      case 'preview_email': {
        const { text } = await loadEmailContent(args);
        const data = extractEmailPreviewData(text);
        return {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      }

      default:
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
    };
  }
}

async function handleRequest(msg: JsonRpcRequest): Promise<void> {
  const { id, method, params } = msg;

  if (!method) {
    if (id !== undefined) {
      sendError(id, -32600, 'Invalid Request: missing method');
    }
    return;
  }

  switch (method) {
    case 'initialize': {
      const requestedVersion =
        typeof params?.protocolVersion === 'string'
          ? params.protocolVersion
          : DEFAULT_PROTOCOL_VERSION;
      if (id !== undefined) {
        sendResult(id, {
          protocolVersion: requestedVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: SERVER_NAME,
            version: SERVER_VERSION,
          },
        });
      }
      return;
    }

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return;

    case 'ping': {
      if (id !== undefined) {
        sendResult(id, {});
      }
      return;
    }

    case 'tools/list': {
      if (id !== undefined) {
        sendResult(id, { tools: TOOLS });
      }
      return;
    }

    case 'tools/call': {
      const toolName = typeof params?.name === 'string' ? params.name : '';
      const toolArgs =
        params?.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      const result = await handleToolCall(toolName, toolArgs);
      if (id !== undefined) {
        sendResult(id, result);
      }
      return;
    }

    default: {
      if (id !== undefined) {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    }
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) {
    return;
  }
  let parsed: JsonRpcRequest;
  try {
    parsed = JSON.parse(trimmed) as JsonRpcRequest;
  } catch {
    sendError(null, -32700, 'Parse error');
    return;
  }
  void handleRequest(parsed).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    if (parsed.id !== undefined) {
      sendError(parsed.id, -32603, message);
    }
  });
});
