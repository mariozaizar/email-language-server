import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  anonymizeEmailDocument,
  buildCodeActions,
  CMD_GENERATE_DELIVERY_REPORT,
  CMD_PREVIEW_IN_BROWSER,
  CMD_SAVE_ATTACHMENT,
  generateDeliveryReportMarkdown,
} from '../dist/lib.mjs';
import { LspTestClient } from './lspTestClient.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES_DIR = join(REPO_ROOT, 'fixtures', 'emails');

function cursorAt(line, character = 0) {
  return {
    start: { line, character },
    end: { line, character },
  };
}

test('anonymizeEmailDocument consistently replaces addresses & names while skipping IDs/Base64', () => {
  const eml = [
    'From: "Alice Example" <alice@company.com>',
    'To: Bob Smith <bob@company.com>, noreply@alerts.company.com',
    'Message-ID: <keep-id-123@company.com>',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    'Hi Bob Smith, please email alice@company.com back.',
  ].join('\r\n');

  const res = anonymizeEmailDocument(eml, { rng: () => 0 });
  assert.equal(res.stats.addresses, 3);
  assert.equal(res.stats.names, 2);
  assert.ok(!res.text.includes('alice@company.com'));
  assert.ok(!res.text.includes('bob@company.com'));
  assert.ok(!res.text.includes('Alice Example'));
  assert.ok(!res.text.includes('Bob Smith'));
  assert.ok(res.text.includes('Message-ID: <keep-id-123@company.com>'));
  assert.ok(res.text.includes('noreply@example.com'));
  assert.ok(res.text.includes('\r\n'), 'Should preserve CRLF line endings');
});

test('generateDeliveryReportMarkdown renders header block, delay table, and Mermaid diagrams', () => {
  const eml = readFileSync(join(FIXTURES_DIR, 'headers', 'received_headers.eml'), 'utf8');
  const md = generateDeliveryReportMarkdown(eml);

  assert.ok(md.includes('# Email Delivery Report'));
  assert.ok(md.includes('```eml'));
  assert.ok(md.includes('| Relay | Host | Timestamp | Delay |'));
  assert.ok(md.includes('```mermaid'));
  assert.ok(md.includes('flowchart LR'));
});

test('buildCodeActions offers Save Attachment, See Delivery Report, and Anonymize contextually', () => {
  const attEml = readFileSync(join(FIXTURES_DIR, 'attachments', 'base64_attachment.eml'), 'utf8');
  const attLines = attEml.replace(/\r\n/g, '\n').split('\n');
  const b64Line = attLines.findIndex((l) => l.startsWith('iVBOR'));
  const attActions = buildCodeActions('file:///att.eml', attEml, cursorAt(b64Line, 0));

  assert.ok(
    attActions.some((a) => a.title === 'Email: Save Attachment ("sample_icon_64x64.png")'),
    'Expected Save Attachment action with filename'
  );
  assert.ok(
    attActions.some((a) => a.title === 'Email: Anonymize Email Addresses'),
    'Expected Anonymize action'
  );
  assert.equal(
    attActions.find((a) => a.title === 'Email: See Delivery Report'),
    undefined,
    'Should not offer Delivery Report when no Received headers exist'
  );

  const recEml = readFileSync(join(FIXTURES_DIR, 'headers', 'received_headers.eml'), 'utf8');
  const recActions = buildCodeActions('file:///rec.eml', recEml, cursorAt(0, 0));
  assert.ok(recActions.some((a) => a.title === 'Email: See Delivery Report'));
});

test('email-language-server stdio server executes Save Attachment and Generate Delivery Report non-clobbering', async () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'email-language-server-inspect-'));
  const client = new LspTestClient();
  try {
    const init = await client.initialize(pathToFileURL(tempDir).toString());
    assert.deepEqual(init.capabilities.executeCommandProvider.commands, [
      CMD_SAVE_ATTACHMENT,
      CMD_GENERATE_DELIVERY_REPORT,
      CMD_PREVIEW_IN_BROWSER,
    ]);

    // 1. Save Attachment (twice to verify non-clobbering -2 suffix)
    const attContent = readFileSync(
      join(FIXTURES_DIR, 'attachments', 'base64_attachment.eml'),
      'utf8'
    );
    const attPath = join(tempDir, 'base64_attachment.eml');
    writeFileSync(attPath, attContent, 'utf8');
    const attUri = pathToFileURL(attPath).toString();
    client.openDocument(attUri, attContent);

    const b64Line = attContent.replace(/\r\n/g, '\n').split('\n').findIndex((l) => l.startsWith('iVBOR'));
    const save1 = await client.request('workspace/executeCommand', {
      command: CMD_SAVE_ATTACHMENT,
      arguments: [attUri, cursorAt(b64Line, 0)],
    });
    assert.equal(save1.ok, true);
    assert.equal(save1.filename, 'sample_icon_64x64.png');
    assert.ok(existsSync(save1.savedPath));
    const pngBytes = readFileSync(save1.savedPath);
    assert.equal(pngBytes[0], 0x89);
    assert.equal(pngBytes[1], 0x50);

    const save2 = await client.request('workspace/executeCommand', {
      command: CMD_SAVE_ATTACHMENT,
      arguments: [attUri, cursorAt(b64Line, 0)],
    });
    assert.equal(save2.ok, true);
    assert.equal(save2.filename, 'sample_icon_64x64-2.png');
    assert.ok(existsSync(save2.savedPath));

    const extendedContent = [
      'Content-Type: application/pdf',
      "Content-Disposition: attachment; filename*=UTF-8''reports%2Freport%202026.pdf",
      'Content-Transfer-Encoding: base64',
      '',
      'JVBERi0xLjQK',
    ].join('\n');
    const extendedUri = pathToFileURL(join(tempDir, 'extended.eml')).toString();
    client.openDocument(extendedUri, extendedContent);
    const extendedSave = await client.request('workspace/executeCommand', {
      command: CMD_SAVE_ATTACHMENT,
      arguments: [extendedUri, cursorAt(4)],
    });
    assert.equal(extendedSave.ok, true);
    assert.equal(extendedSave.filename, 'report 2026.pdf');
    assert.equal(extendedSave.savedPath, join(tempDir, 'report 2026.pdf'));
    assert.equal(readFileSync(extendedSave.savedPath, 'utf8'), '%PDF-1.4\n');

    // 2. Generate Delivery Report
    const recContent = readFileSync(join(FIXTURES_DIR, 'headers', 'received_headers.eml'), 'utf8');
    const recPath = join(tempDir, 'received_headers.eml');
    writeFileSync(recPath, recContent, 'utf8');
    const recUri = pathToFileURL(recPath).toString();
    client.openDocument(recUri, recContent);

    const reportRes = await client.request('workspace/executeCommand', {
      command: CMD_GENERATE_DELIVERY_REPORT,
      arguments: [recUri],
    });
    assert.equal(reportRes.ok, true);
    assert.ok(existsSync(reportRes.reportPath));
    assert.ok(readFileSync(reportRes.reportPath, 'utf8').includes('# Email Delivery Report'));
    assert.ok(
      client.serverRequests.some((r) => r.method === 'window/showDocument'),
      'Expected server to request window/showDocument for generated report'
    );
  } finally {
    await client.close();
    rmSync(tempDir, { recursive: true, force: true });
  }
});
