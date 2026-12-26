import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildBase64Hover,
  buildEncodedWordHover,
  buildTimestampHover,
  formatRelativeTime,
} from '../dist/lib.mjs';
import { LspTestClient } from './lspTestClient.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES_DIR = join(REPO_ROOT, 'fixtures', 'emails');

test('formatRelativeTime formats past, present, and future deltas', () => {
  const now = Date.UTC(2026, 11, 16, 12, 0, 0);
  assert.equal(formatRelativeTime(now - 10_000, now), 'just now');
  assert.equal(formatRelativeTime(now - 2 * 3600 * 1000, now), '2 hours ago');
  assert.equal(formatRelativeTime(now + 3 * 86400 * 1000, now), 'in 3 days');
});

test('buildTimestampHover parses RFC 5322 and MBOX asctime dates with Local + relative time', () => {
  const now = Date.UTC(2026, 11, 16, 14, 0, 0);
  const rfcLine = 'Date: Wed, 16 Dec 2026 12:00:00 +0000';
  const rfc = buildTimestampHover(rfcLine, 12, now);
  assert.ok(rfc);
  assert.equal(rfc.relative, '2 hours ago');
  assert.ok(rfc.markdown.includes('**Local Time:**'));
  assert.ok(!rfc.markdown.includes('**UTC:**'));

  const mboxLine = 'From alice@example.com Wed Dec 16 12:00:00 2026';
  const mbox = buildTimestampHover(mboxLine, 30, now);
  assert.ok(mbox);
  assert.ok(mbox.markdown.includes('**Local Time:**'));
});

test('buildEncodedWordHover decodes RFC 2047 Base64 and Quoted-Printable runs', () => {
  const line = 'Subject: =?UTF-8?B?SGVsbG8gV29ybGQh?= =?UTF-8?Q?_Caf=C3=A9?=';
  const hover = buildEncodedWordHover(line, 15);
  assert.ok(hover);
  assert.equal(hover.decoded, 'Hello World! Café');
  assert.ok(hover.markdown.includes('**RFC 2047 Decoded:** Hello World! Café'));
  assert.ok(hover.markdown.includes('UTF-8 (Base64)'));
  assert.ok(hover.markdown.includes('UTF-8 (Quoted-Printable)'));
});

test('buildBase64Hover decodes text, escapes code fences, and truncates >100 lines', () => {
  const body = Array.from({ length: 120 }, (_, i) =>
    i === 0 ? '```malicious```' : `Line ${i + 1}`
  ).join('\n');
  const b64 = Buffer.from(body, 'utf8').toString('base64');
  const wrapped = b64.match(/.{1,76}/g).join('\n');
  const doc = `Content-Type: text/plain; charset="UTF-8"\nContent-Transfer-Encoding: base64\n\n${wrapped}\n`;

  const hover = buildBase64Hover(doc, 3);
  assert.ok(hover);
  assert.equal(hover.kind, 'text');
  assert.ok(hover.markdown.includes('` ` `malicious` ` `'));
  assert.ok(hover.markdown.includes('20 more lines truncated'));
});

test('buildBase64Hover supports custom saveAttachmentAction wording for binary payloads', () => {
  const binaryBytes = Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f]);
  const b64 = binaryBytes.toString('base64');
  const doc = `Content-Transfer-Encoding: base64\n\n${b64}\n`;

  const defaultHover = buildBase64Hover(doc, 2);
  assert.ok(defaultHover);
  assert.equal(defaultHover.kind, 'binary');
  assert.ok(defaultHover.markdown.includes('**Email: Save Attachment**'));
  assert.ok(!defaultHover.markdown.includes('Code Action'));

  const customHover = buildBase64Hover(doc, 2, {
    saveAttachmentAction: '**Email > Save Attachment**',
  });
  assert.ok(customHover);
  assert.ok(customHover.markdown.includes('**Email > Save Attachment**'));
});

test('buildBase64Hover extracts PNG dimensions and inline data URI from real attachment fixture', () => {
  const eml = readFileSync(join(FIXTURES_DIR, 'attachments', 'base64_attachment.eml'), 'utf8');
  const lines = eml.replace(/\r\n/g, '\n').split('\n');
  const b64Line = lines.findIndex((l) => l.startsWith('iVBOR'));
  assert.ok(b64Line >= 0, 'Expected PNG Base64 line in base64_attachment.eml');

  const hover = buildBase64Hover(eml, b64Line);
  assert.ok(hover);
  assert.equal(hover.kind, 'image');
  assert.ok(hover.markdown.includes('`image/png`'));
  assert.ok(hover.markdown.includes('64×64 px'));
  assert.ok(hover.markdown.includes('![Base64 image preview](data:image/png;base64,'));

  const noInlineHover = buildBase64Hover(eml, b64Line, { inlineImages: false });
  assert.ok(noInlineHover);
  assert.equal(noInlineHover.kind, 'image');
  assert.ok(noInlineHover.markdown.includes('`image/png`'));
  assert.ok(noInlineHover.markdown.includes('64×64 px'));
  assert.ok(!noInlineHover.markdown.includes('data:image/png'));
  assert.ok(noInlineHover.markdown.includes('**Email: Save Attachment**'));

  const gifOnlyHover = buildBase64Hover(eml, b64Line, { inlineImageFormats: ['image/gif'] });
  assert.ok(gifOnlyHover);
  assert.ok(!gifOnlyHover.markdown.includes('data:image/png'));
  assert.ok(gifOnlyHover.markdown.includes('PNG images'));
});

test('buildBase64Hover detects WebP, BMP, ICO, and SVG payloads with concise format notices', () => {
  // WebP (VP8X 320x240)
  const webp = Buffer.alloc(30);
  webp.write('RIFF', 0, 'ascii');
  webp.writeUInt32LE(22, 4);
  webp.write('WEBP', 8, 'ascii');
  webp.write('VP8X', 12, 'ascii');
  webp.writeUInt32LE(10, 16);
  const webpW = 320 - 1;
  const webpH = 240 - 1;
  webp[24] = webpW & 0xff;
  webp[25] = (webpW >> 8) & 0xff;
  webp[26] = (webpW >> 16) & 0xff;
  webp[27] = webpH & 0xff;
  webp[28] = (webpH >> 8) & 0xff;
  webp[29] = (webpH >> 16) & 0xff;

  const webpDoc = `Content-Type: image/webp\nContent-Transfer-Encoding: base64\n\n${webp.toString('base64')}\n`;
  const webpHover = buildBase64Hover(webpDoc, 3);
  assert.ok(webpHover);
  assert.equal(webpHover.kind, 'image');
  assert.ok(webpHover.markdown.includes('`image/webp`'));
  assert.ok(webpHover.markdown.includes('320×240 px'));
  assert.ok(webpHover.markdown.includes('WebP images'));
  assert.ok(!webpHover.markdown.includes('data:image/webp'));

  // BMP (BITMAPINFOHEADER 64x32)
  const bmp = Buffer.alloc(54);
  bmp.write('BM', 0, 'ascii');
  bmp.writeUInt32LE(54, 2);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(64, 18);
  bmp.writeInt32LE(32, 22);

  const bmpDoc = `Content-Type: image/bmp\nContent-Transfer-Encoding: base64\n\n${bmp.toString('base64')}\n`;
  const bmpHover = buildBase64Hover(bmpDoc, 3);
  assert.ok(bmpHover);
  assert.equal(bmpHover.kind, 'image');
  assert.ok(bmpHover.markdown.includes('`image/bmp`'));
  assert.ok(bmpHover.markdown.includes('64×32 px'));
  assert.ok(bmpHover.markdown.includes('BMP images'));
  assert.ok(!bmpHover.markdown.includes('data:image/bmp'));

  // ICO (16x16)
  const ico = Buffer.alloc(22);
  ico.writeUInt16LE(0, 0);
  ico.writeUInt16LE(1, 2);
  ico.writeUInt16LE(1, 4);
  ico[6] = 16;
  ico[7] = 16;

  const icoDoc = `Content-Type: image/x-icon\nContent-Transfer-Encoding: base64\n\n${ico.toString('base64')}\n`;
  const icoHover = buildBase64Hover(icoDoc, 3);
  assert.ok(icoHover);
  assert.equal(icoHover.kind, 'image');
  assert.ok(icoHover.markdown.includes('`image/x-icon`'));
  assert.ok(icoHover.markdown.includes('16×16 px'));
  assert.ok(icoHover.markdown.includes('ICO images'));
  assert.ok(!icoHover.markdown.includes('data:image/x-icon'));

  // SVG (with XML prolog, custom saveAttachmentAction)
  const svg = Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10"/></svg>',
    'utf8'
  );
  const svgDoc = `Content-Type: image/svg+xml\nContent-Transfer-Encoding: base64\n\n${svg.toString('base64')}\n`;
  const svgHover = buildBase64Hover(svgDoc, 3, {
    saveAttachmentAction: '**Email > Save Attachment**',
  });
  assert.ok(svgHover);
  assert.equal(svgHover.kind, 'image');
  assert.ok(svgHover.markdown.includes('`image/svg+xml`'));
  assert.ok(svgHover.markdown.includes('SVG images'));
  assert.ok(svgHover.markdown.includes('**Email > Save Attachment**'));
  assert.ok(!svgHover.markdown.includes('data:image/svg+xml'));
});

test('email-language-server stdio server responds to textDocument/hover and respects hover.enabled', async () => {
  const client = new LspTestClient();
  try {
    const init = await client.initialize(pathToFileURL(FIXTURES_DIR).toString());
    assert.equal(init.capabilities.hoverProvider, true);

    const uri = 'file:///test-hover.eml';
    const content = [
      'Date: Wed, 16 Dec 2026 12:00:00 +0000',
      'Subject: =?UTF-8?B?SGVsbG8gWmVkIQ==?=',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('Hello from Base64 hover test!\nSecond line.', 'utf8').toString('base64'),
    ].join('\n');
    client.openDocument(uri, content);

    const tsHover = await client.request('textDocument/hover', {
      textDocument: { uri },
      position: { line: 0, character: 12 },
    });
    assert.ok(tsHover?.contents?.value.includes('**Local Time:**'));

    const ewHover = await client.request('textDocument/hover', {
      textDocument: { uri },
      position: { line: 1, character: 15 },
    });
    assert.ok(ewHover?.contents?.value.includes('Hello Zed!'));

    const b64Hover = await client.request('textDocument/hover', {
      textDocument: { uri },
      position: { line: 5, character: 5 },
    });
    assert.ok(b64Hover?.contents?.value.includes('Hello from Base64 hover test!'));

    // LSP server enables inline image/png by default, while JPEG/GIF show format notices
    const imgEml = readFileSync(join(FIXTURES_DIR, 'attachments', 'image_formats.eml'), 'utf8');
    const imgLines = imgEml.replace(/\r\n/g, '\n').split('\n');
    const pngLine = imgLines.findIndex((l) => l.startsWith('iVBOR'));
    const jpgLine = imgLines.findIndex((l) => l.startsWith('/9j/'));
    const imgUri = 'file:///test-image-hover.eml';
    client.openDocument(imgUri, imgEml);

    const defaultPngHover = await client.request('textDocument/hover', {
      textDocument: { uri: imgUri },
      position: { line: pngLine, character: 5 },
    });
    assert.ok(defaultPngHover?.contents?.value.includes('![Base64 image preview](data:image/png;base64,'));

    const defaultJpgHover = await client.request('textDocument/hover', {
      textDocument: { uri: imgUri },
      position: { line: jpgLine, character: 5 },
    });
    assert.ok(defaultJpgHover?.contents?.value.includes('`image/jpeg`'));
    assert.ok(!defaultJpgHover?.contents?.value.includes('data:image/jpeg'));

    // Opting into JPEG via workspace/didChangeConfiguration enables inline JPEG data URIs
    client.notify('workspace/didChangeConfiguration', {
      settings: { hover: { inlineImageFormats: ['image/png', 'image/jpeg'] } },
    });
    const inlineJpgHover = await client.request('textDocument/hover', {
      textDocument: { uri: imgUri },
      position: { line: jpgLine, character: 5 },
    });
    assert.ok(inlineJpgHover?.contents?.value.includes('![Base64 image preview](data:image/jpeg;base64,'));

    // Disabling inlineImages turns off PNG inline preview as well
    client.notify('workspace/didChangeConfiguration', {
      settings: { hover: { inlineImages: false } },
    });
    const disabledInlinePngHover = await client.request('textDocument/hover', {
      textDocument: { uri: imgUri },
      position: { line: pngLine, character: 5 },
    });
    assert.ok(disabledInlinePngHover?.contents?.value.includes('`image/png`'));
    assert.ok(!disabledInlinePngHover?.contents?.value.includes('data:image/png'));

    // Disable hovers via workspace/didChangeConfiguration
    client.notify('workspace/didChangeConfiguration', {
      settings: { hover: { enabled: false } },
    });
    const disabledHover = await client.request('textDocument/hover', {
      textDocument: { uri },
      position: { line: 0, character: 12 },
    });
    assert.equal(disabledHover, null);
  } finally {
    await client.close();
  }
});
