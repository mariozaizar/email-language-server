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
