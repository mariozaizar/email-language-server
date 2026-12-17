import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateDeliveryReportMarkdown } from './deliveryReport.js';
import { extractAttachmentFromDocument } from './emailTransforms.js';
import type { Range } from './lspTypes.js';
import { buildEmailPreviewWebviewHtml } from './previewHtml.js';

export const CMD_SAVE_ATTACHMENT = 'email.saveAttachment';
export const CMD_GENERATE_DELIVERY_REPORT = 'email.generateDeliveryReport';
export const CMD_PREVIEW_IN_BROWSER = 'email.previewInBrowser';

function resolveOutputDirectory(documentUri: string): string {
  if (documentUri.startsWith('file://')) {
    try {
      return path.dirname(fileURLToPath(documentUri));
    } catch {
      // Fall through to temp directory
    }
  }
  return os.tmpdir();
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve a non-clobbering file path inside `dir` (appends `-2`, `-3`, ...
 * before the extension if the base filename already exists).
 */
export async function resolveUniqueFilePath(dir: string, filename: string): Promise<string> {
  const ext = path.extname(filename);
  const stem = path.basename(filename, ext);

  for (let suffix = 1; suffix <= 999; suffix += 1) {
    const candidateName = suffix === 1 ? filename : `${stem}-${suffix}${ext}`;
    const candidatePath = path.join(dir, candidateName);
    if (!(await fileExists(candidatePath))) {
      return candidatePath;
    }
  }

  return path.join(dir, `${stem}-${Date.now()}${ext}`);
}

function sliceRangeText(documentText: string, range?: Range): string | undefined {
  if (!range) {
    return undefined;
  }
  if (
    range.start.line === range.end.line &&
    range.start.character === range.end.character
  ) {
    return undefined;
  }
  const lines = documentText.replace(/\r\n/g, '\n').split('\n');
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

export interface SaveAttachmentExecutionResult {
  ok: boolean;
  savedPath?: string;
  filename?: string;
  byteLength?: number;
  message: string;
}

/**
 * Extract the attachment at `range` (or enclosing MIME part) and save it to a
 * non-clobbering path alongside the `.eml` document.
 */
export async function executeSaveAttachment(
  documentUri: string,
  documentText: string,
  range?: Range
): Promise<SaveAttachmentExecutionResult> {
  const cursorLine = range?.start.line ?? 0;
  const selectedText = sliceRangeText(documentText, range);
  const extracted = extractAttachmentFromDocument(documentText, cursorLine, selectedText);

  if (!extracted) {
    return {
      ok: false,
      message: 'No attachment payload found at cursor or selection.',
    };
  }

  const outDir = resolveOutputDirectory(documentUri);
  const targetPath = await resolveUniqueFilePath(outDir, extracted.filename);
  await fs.writeFile(targetPath, extracted.bytes);

  return {
    ok: true,
    savedPath: targetPath,
    filename: path.basename(targetPath),
    byteLength: extracted.bytes.byteLength,
    message: `Saved ${path.basename(targetPath)} (${extracted.bytes.byteLength} bytes) to ${targetPath}`,
  };
}

export interface DeliveryReportExecutionResult {
  ok: boolean;
  reportPath?: string;
  reportUri?: string;
  message: string;
}

/**
 * Generate a Markdown delivery report from `Received:` headers, save it to a
 * non-clobbering `email-delivery-report.md` path alongside the `.eml` file,
 * and return its file URI for `window/showDocument`.
 */
export async function executeGenerateDeliveryReport(
  documentUri: string,
  documentText: string
): Promise<DeliveryReportExecutionResult> {
  const markdown = generateDeliveryReportMarkdown(documentText);
  if (!markdown) {
    return {
      ok: false,
      message: 'No Received headers found in this email.',
    };
  }

  const outDir = resolveOutputDirectory(documentUri);
  const targetPath = await resolveUniqueFilePath(outDir, 'email-delivery-report.md');
  await fs.writeFile(targetPath, markdown, 'utf8');

  return {
    ok: true,
    reportPath: targetPath,
    reportUri: pathToFileURL(targetPath).toString(),
    message: `Generated delivery report at ${targetPath}`,
  };
}

export interface PreviewExecutionResult {
  ok: boolean;
  previewPath: string;
  previewUri: string;
  message: string;
}

/**
 * Render a sanitized standalone HTML preview of `documentText` (blocking
 * scripts and remote images by default, resolving `cid:` inline images) into
 * a temporary `.html` file and return its `file://` URI for `window/showDocument`.
 */
export async function executePreviewInBrowser(
  documentUri: string,
  documentText: string,
  options?: { allowRemoteImages?: boolean; outputDir?: string }
): Promise<PreviewExecutionResult> {
  let title = 'Email';
  if (documentUri.startsWith('file://')) {
    try {
      title = path.basename(fileURLToPath(documentUri));
    } catch {
      // Keep default title
    }
  }

  const safeStem = title.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/\.+$/, '') || 'email';
  const outDir = options?.outputDir ?? os.tmpdir();
  const previewPath = path.join(outDir, `zed-email-preview-${safeStem}.html`);
  const html = buildEmailPreviewWebviewHtml(documentText, {
    allowRemoteImages: options?.allowRemoteImages === true,
    title,
  });

  await fs.writeFile(previewPath, html, 'utf8');
  const previewUri = pathToFileURL(previewPath).toString();

  return {
    ok: true,
    previewPath,
    previewUri,
    message: `Opened sanitized email preview: ${previewPath}`,
  };
}
