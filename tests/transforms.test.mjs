import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildCodeActions, extractAttachmentFromDocument, parseEmailDocument } from '../dist/lib.mjs';
import { LspTestClient } from './lspTestClient.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES_DIR = join(REPO_ROOT, 'fixtures', 'emails');

function cursorAt(line, character = 0) {
  return {
    start: { line, character },
    end: { line, character },
  };
}

test('attachment extraction decodes RFC 2231 filenames using their declared charset', () => {
  const cases = [
    ["Content-Disposition: attachment; filename*=UTF-8''report%202026.pdf", 'report 2026.pdf'],
    ["Content-Type: application/pdf; name*=ISO-8859-1'fr'caf%E9.pdf", 'café.pdf'],
    ['Content-Disposition: attachment; filename="Q%2026.pdf"', 'Q%2026.pdf'],
    ["Content-Disposition: attachment; filename*=UTF-8''bad%2G.pdf", "UTF-8''bad%2G.pdf"],
  ];

  for (const [header, filename] of cases) {
    const doc = [header, 'Content-Transfer-Encoding: base64', '', 'JVBERi0xLjQK'].join('\n');
    const extracted = extractAttachmentFromDocument(doc, 3);
    assert.equal(extracted?.filename, filename, header);
    assert.equal(extracted?.bytes.toString(), '%PDF-1.4\n');
  }
});

test('attachment filename selection prefers extended names and disposition headers', () => {
  const cases = [
    [
      'Content-Disposition: attachment; filename="cafe.pdf"; filename*=UTF-8\'\'caf%C3%A9.pdf',
      'café.pdf',
    ],
    [
      'Content-Type: application/pdf; name="first.pdf"\n'
        + 'Content-Disposition: inline; filename*=UTF-8\'\'preferred.pdf',
      'preferred.pdf',
    ],
    [
      'Content-Type: application/pdf; name*=UTF-8\'\'type.pdf\n'
        + 'Content-Disposition: attachment; filename="disposition.pdf"',
      'disposition.pdf',
    ],
    [
      'Content-Type: application/pdf; name="fallback.pdf"; name*=UTF-8\'\'preferred.pdf',
      'preferred.pdf',
    ],
    [
      'Content-Disposition: inline; filename*=UTF-8\'\'; filename="fallback; 2026.pdf"',
      'fallback; 2026.pdf',
    ],
    [
      'Content-Type: application/pdf; name="from-type.pdf"\n'
        + 'Content-Disposition: inline; filename*=UTF-8\'\'',
      'from-type.pdf',
    ],
  ];

  for (const [headers, filename] of cases) {
    const lines = [...headers.split('\n'), 'Content-Transfer-Encoding: base64', '', 'JVBERi0xLjQK'];
    assert.equal(extractAttachmentFromDocument(lines.join('\n'), lines.length - 1)?.filename, filename, headers);
  }
});

test('an empty extended name does not make an inline part an attachment', () => {
  const doc = [
    "Content-Disposition: inline; filename*=UTF-8''",
    'Content-Transfer-Encoding: base64',
    '',
    'JVBERi0xLjQK',
  ].join('\n');
  const [message] = parseEmailDocument(doc).messages;
  assert.equal(message.filename, null);
  assert.equal(message.isAttachment, false);
});

test('buildCodeActions expands contiguous Base64 text blocks and skips binary payloads', () => {
  const b64 = Buffer.from('Hello from multi-line Base64 payload!', 'utf8').toString('base64');
  const line1 = b64.slice(0, 24);
  const line2 = b64.slice(24);
  const doc = [
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    line1,
    line2,
  ].join('\n');

  const actions = buildCodeActions('file:///test.eml', doc, cursorAt(3, 4));
  const decodeAction = actions.find((a) => a.title === 'Email: Decode Base64');
  assert.ok(decodeAction);
  const edit = decodeAction.edit.changes['file:///test.eml'][0];
  assert.equal(edit.range.start.line, 3);
  assert.equal(edit.range.end.line, 4);
  assert.equal(edit.newText, 'Hello from multi-line Base64 payload!');

  // Binary PNG attachment must NOT offer in-place Base64 decode
  const pngEml = readFileSync(join(FIXTURES_DIR, 'attachments', 'base64_attachment.eml'), 'utf8');
  const pngLines = pngEml.replace(/\r\n/g, '\n').split('\n');
  const pngLine = pngLines.findIndex((l) => l.startsWith('iVBOR'));
  const pngActions = buildCodeActions('file:///png.eml', pngEml, cursorAt(pngLine, 2));
  assert.equal(
    pngActions.find((a) => a.title === 'Email: Decode Base64'),
    undefined,
    'Binary PNG payload should not offer in-place Base64 decode'
  );
});

test('buildCodeActions decodes soft-wrapped Quoted-Printable with charset awareness', () => {
  const doc = [
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'Caf=C3=A9 =',
    'au lait',
  ].join('\n');

  const actions = buildCodeActions('file:///qp.eml', doc, cursorAt(3, 2));
  const qpAction = actions.find((a) => a.title === 'Email: Decode Quoted-Printable');
  assert.ok(qpAction);
  const edit = qpAction.edit.changes['file:///qp.eml'][0];
  assert.equal(edit.range.start.line, 3);
  assert.equal(edit.range.end.line, 4);
  assert.equal(edit.newText, 'Café au lait');
});

test('buildCodeActions offers RFC 2047 Decode Encoded-Words only when encoded-words exist', () => {
  const doc = 'Subject: =?UTF-8?B?SGVsbG8gWmVkIQ==?=\n\nPlain body';
  const headerActions = buildCodeActions('file:///ew.eml', doc, cursorAt(0, 10));
  const ewAction = headerActions.find((a) => a.title === 'Email: Decode Encoded-Words');
  assert.ok(ewAction);
  assert.equal(ewAction.edit.changes['file:///ew.eml'][0].newText, 'Subject: Hello Zed!');

  const bodyActions = buildCodeActions('file:///ew.eml', doc, cursorAt(2, 0));
  assert.equal(
    bodyActions.find((a) => a.title === 'Email: Decode Encoded-Words'),
    undefined
  );
});

test('email-language-server stdio server responds to textDocument/codeAction with WorkspaceEdits', async () => {
  const client = new LspTestClient();
  try {
    const init = await client.initialize(pathToFileURL(FIXTURES_DIR).toString());
    assert.equal(init.capabilities.codeActionProvider, true);

    const uri = 'file:///actions.eml';
    client.openDocument(
      uri,
      ['Subject: =?UTF-8?B?VGVzdA==?=', '', 'Hello café'].join('\n')
    );

    const headerActions = await client.request('textDocument/codeAction', {
      textDocument: { uri },
      range: cursorAt(0, 0),
      context: { diagnostics: [] },
    });
    assert.ok(headerActions.some((a) => a.title === 'Email: Decode Encoded-Words'));

    const bodyActions = await client.request('textDocument/codeAction', {
      textDocument: { uri },
      range: { start: { line: 2, character: 0 }, end: { line: 2, character: 10 } },
      context: { diagnostics: [] },
    });
    const encB64 = bodyActions.find((a) => a.title === 'Email: Encode Base64');
    const encQp = bodyActions.find((a) => a.title === 'Email: Encode Quoted-Printable');
    assert.ok(encB64);
    assert.ok(encQp);
    assert.equal(encB64.edit.changes[uri][0].newText, Buffer.from('Hello café', 'utf8').toString('base64'));
    assert.equal(encQp.edit.changes[uri][0].newText, 'Hello caf=C3=A9');
  } finally {
    await client.close();
  }
});
