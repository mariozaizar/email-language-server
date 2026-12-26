import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildCodeActions,
  buildEmailPreviewWebviewHtml,
  CMD_PREVIEW_IN_BROWSER,
} from '../dist/lib.mjs';
import { LspTestClient } from './lspTestClient.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES_DIR = join(REPO_ROOT, 'fixtures', 'emails');

test('buildEmailPreviewWebviewHtml sanitizes scripts/event handlers and blocks remote images by default', () => {
  const eml = [
    'From: Alice <alice@example.com>',
    'To: Bob <bob@example.com>',
    'Subject: Security Test',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    '<div><script>alert(1)</script><p onclick="evil()">Safe</p><img src="https://tracker.example/pixel.gif"><a href="javascript:alert(2)">link</a></div>',
  ].join('\n');

  const htmlDefault = buildEmailPreviewWebviewHtml(eml, { title: 'test.eml' });
  assert.ok(!htmlDefault.includes('<script'));
  assert.ok(!htmlDefault.includes('onclick='));
  assert.ok(!htmlDefault.includes('javascript:'));
  assert.ok(htmlDefault.includes("img-src data:;"));
  assert.ok(htmlDefault.includes('Safe'));

  const htmlRemote = buildEmailPreviewWebviewHtml(eml, {
    title: 'test.eml',
    allowRemoteImages: true,
  });
  assert.ok(htmlRemote.includes("img-src data: https: http:;"));
});

test('buildEmailPreviewWebviewHtml supports editor-neutral layout, settingName, and codeFontFamily options', () => {
  const eml = 'From: Alice <alice@example.com>\nSubject: Plain\n\nHello world.\n';
  const html = buildEmailPreviewWebviewHtml(eml, {
    title: 'plain.eml',
    settingName: 'email.preview.allowRemoteImages',
    constrainWidth: false,
    codeFontFamily: 'var(--vscode-editor-font-family, monospace)',
  });

  assert.ok(html.includes('class="email-preview-shell"'));
  assert.ok(!html.includes('zed-email-preview-shell'));
  assert.ok(!html.includes('max-width: 960px;'));
  assert.ok(html.includes('<code>email.preview.allowRemoteImages</code>'));
  assert.ok(html.includes('font-family: var(--vscode-editor-font-family, monospace);'));
});

test('buildEmailPreviewWebviewHtml resolves inline cid: images and lists attachments', () => {
  const eml = readFileSync(join(FIXTURES_DIR, 'multipart', 'nested_multipart.eml'), 'utf8');
  const html = buildEmailPreviewWebviewHtml(eml, { title: 'nested_multipart.eml' });

  assert.ok(html.includes('data:image/png;base64,'), 'Expected resolved inline cid: PNG');
  assert.ok(html.includes('summary.txt'), 'Expected attachment badge for summary.txt');
});

test('email-language-server stdio server offers and executes Preview Contents in Browser', async () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'email-language-server-preview-'));
  const client = new LspTestClient();
  let generatedPath = '';
  try {
    await client.initialize(pathToFileURL(tempDir).toString());

    const emlContent = readFileSync(join(FIXTURES_DIR, 'multipart', 'nested_multipart.eml'), 'utf8');
    const emlPath = join(tempDir, 'nested_multipart.eml');
    writeFileSync(emlPath, emlContent, 'utf8');
    const emlUri = pathToFileURL(emlPath).toString();
    client.openDocument(emlUri, emlContent);

    const actions = buildCodeActions(emlUri, emlContent, {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 0 },
    });
    assert.ok(actions.some((a) => a.title === 'Email: Preview Contents in Browser'));

    const res = await client.request('workspace/executeCommand', {
      command: CMD_PREVIEW_IN_BROWSER,
      arguments: [emlUri],
    });
    assert.equal(res.ok, true);
    generatedPath = res.previewPath;
    assert.ok(existsSync(res.previewPath));
    const rendered = readFileSync(res.previewPath, 'utf8');
    assert.ok(rendered.includes('<!DOCTYPE html>'));
    assert.ok(rendered.includes('data:image/png;base64,'));
    assert.ok(
      client.serverRequests.some(
        (r) => r.method === 'window/showDocument' && r.params?.external === true
      ),
      'Expected window/showDocument with external: true'
    );
  } finally {
    await client.close();
    if (generatedPath && existsSync(generatedPath)) {
      rmSync(generatedPath, { force: true });
    }
    rmSync(tempDir, { recursive: true, force: true });
  }
});
