import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildDocumentSymbols,
  buildFoldingRanges,
  buildTemplateCompletions,
  findWorkspaceMessageIds,
} from '../dist/lib.mjs';
import { LspTestClient } from './lspTestClient.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES_DIR = join(REPO_ROOT, 'fixtures', 'emails');

test('buildDocumentSymbols matches email.sublime-syntax format for multipart & attachments', () => {
  const eml = readFileSync(join(FIXTURES_DIR, 'attachments', 'base64_attachment.eml'), 'utf8');
  const symbols = buildDocumentSymbols(eml);

  assert.equal(symbols[0].name, 'Message-ID: base64-attachment-fixture-001@example.com');
  assert.equal(symbols[1].name, 'Multipart: multipart/mixed');
  assert.equal(symbols[1].children?.[0]?.name, 'Attachment: image/png "sample_icon_64x64.png"');
});

test('buildDocumentSymbols distinguishes Multipart, Part, and Attachment', () => {
  const eml = readFileSync(join(FIXTURES_DIR, 'multipart', 'nested_multipart.eml'), 'utf8');
  const symbols = buildDocumentSymbols(eml);

  assert.ok(symbols[0].name.startsWith('Message-ID: '));
  assert.equal(symbols[1].name, 'Multipart: multipart/mixed');
  const mixedChildren = symbols[1].children ?? [];
  assert.ok(mixedChildren.some((s) => s.name === 'Multipart: multipart/related'));
  assert.ok(mixedChildren.some((s) => s.name === 'Attachment: text/plain "summary.txt"'));
});

test('buildDocumentSymbols returns per-message tree for MBOX archives', () => {
  const mbox = readFileSync(join(FIXTURES_DIR, 'formats', 'unix_mailbox.mbox'), 'utf8');
  const symbols = buildDocumentSymbols(mbox);

  assert.ok(symbols.length >= 2, 'Expected multiple top-level Message symbols');
  assert.ok(symbols[0].name.startsWith('Message 1'));
  assert.ok(Array.isArray(symbols[0].children) && symbols[0].children.length > 0);
});

test('buildFoldingRanges computes MBOX, header, MIME part, and Base64 folds', () => {
  const mbox = readFileSync(join(FIXTURES_DIR, 'formats', 'unix_mailbox.mbox'), 'utf8');
  const mboxFolds = buildFoldingRanges(mbox);
  assert.ok(mboxFolds.some((f) => f.startLine === 0 && f.endLine >= 20));

  const att = readFileSync(join(FIXTURES_DIR, 'attachments', 'base64_attachment.eml'), 'utf8');
  const attFolds = buildFoldingRanges(att);
  assert.ok(attFolds.length >= 3, 'Expected header, MIME part, and Base64 folding ranges');
});

test('findWorkspaceMessageIds finds Message-IDs across fixture corpus', async () => {
  const all = await findWorkspaceMessageIds([FIXTURES_DIR], '');
  assert.ok(all.length > 0, 'Expected Message-IDs across fixture corpus');
  assert.ok(all.every((s) => s.name.startsWith('<') && s.name.endsWith('>')));

  const sampleId = all[0].name.slice(1, -1);
  const filtered = await findWorkspaceMessageIds([FIXTURES_DIR], sampleId.slice(0, 6));
  assert.ok(filtered.some((s) => s.name === all[0].name));
});

test('buildTemplateCompletions injects live RFC 5322 UTC Date and Message-ID', () => {
  const fixedDate = new Date('2026-12-16T15:30:45Z');
  const items = buildTemplateCompletions(fixedDate);

  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((i) => i.label),
    ['email-template-plain-text', 'email-template-html', 'email-template-multipart']
  );
  for (const item of items) {
    assert.ok(item.insertText.includes('Date: Wed, 16 Dec 2026 15:30:45 +0000'));
    assert.ok(item.insertText.includes(`Message-ID: <msg-${fixedDate.getTime()}@example.com>`));
  }
});

test('email-language-server stdio server handles initialize, documentSymbol, foldingRange, workspace/symbol, and completion', async () => {
  const client = new LspTestClient();
  try {
    const init = await client.initialize(pathToFileURL(FIXTURES_DIR).toString());
    assert.equal(init.serverInfo.name, 'email-language-server');
    assert.equal(init.capabilities.documentSymbolProvider, true);
    assert.equal(init.capabilities.workspaceSymbolProvider, true);
    assert.equal(init.capabilities.foldingRangeProvider, true);

    const filePath = join(FIXTURES_DIR, 'attachments', 'base64_attachment.eml');
    const uri = pathToFileURL(filePath).toString();
    client.openDocument(uri, readFileSync(filePath, 'utf8'));

    const docSymbols = await client.request('textDocument/documentSymbol', {
      textDocument: { uri },
    });
    assert.ok(Array.isArray(docSymbols) && docSymbols.length >= 2);
    assert.equal(docSymbols[0].name, 'Message-ID: base64-attachment-fixture-001@example.com');
    assert.equal(docSymbols[1].name, 'Multipart: multipart/mixed');
    assert.equal(docSymbols[1].children?.[0]?.name, 'Attachment: image/png "sample_icon_64x64.png"');

    const folds = await client.request('textDocument/foldingRange', {
      textDocument: { uri },
    });
    assert.ok(Array.isArray(folds) && folds.length >= 3);

    const wsSymbols = await client.request('workspace/symbol', { query: '' });
    assert.ok(Array.isArray(wsSymbols) && wsSymbols.length > 0);

    const completions = await client.request('textDocument/completion', {
      textDocument: { uri },
      position: { line: 0, character: 0 },
    });
    assert.equal(completions.length, 3);
    assert.equal(completions[0].label, 'email-template-plain-text');
  } finally {
    await client.close();
  }
});
