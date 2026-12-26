import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { describe, it } from 'node:test';

const MCP_BIN = path.resolve(import.meta.dirname, '..', 'dist', 'email-mcp-server.cjs');

const SAMPLE_EMAIL = [
  'From: =?UTF-8?B?QWxpY2UgU21pdGg=?= <alice@example.com>',
  'To: Bob Jones <bob@company.org>',
  'Subject: =?UTF-8?Q?Quarterly_Report_=E2=9C=93?=',
  'Date: Tue, 15 Dec 2026 10:00:00 +0000',
  'Message-ID: <report-123@example.com>',
  'Received: from mail.example.com (mail.example.com [192.0.2.10])',
  '  by mx.company.org with ESMTPS (TLSv1.3); Tue, 15 Dec 2026 10:00:05 +0000',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="b1"',
  '',
  '--b1',
  'Content-Type: text/html; charset="utf-8"',
  '',
  '<p onclick="evil()">Hello Bob!</p><script>alert(1)</script>',
  '--b1',
  'Content-Type: text/plain; name="notes.txt"',
  'Content-Disposition: attachment; filename="notes.txt"',
  'Content-Transfer-Encoding: base64',
  '',
  'SGVsbG8gZnJvbSBhdHRhY2htZW50IQ==',
  '--b1--',
  '',
].join('\r\n');

function createMcpClient() {
  const child = spawn(process.execPath, [MCP_BIN], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let nextId = 1;

  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    if (!line.trim()) {
      return;
    }
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve } = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  });

  return {
    request(method, params = {}) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Timed out waiting for ${method}`));
        }, 5000);
        pending.set(id, {
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg);
          },
        });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    },
    notify(method, params = {}) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    },
    close() {
      rl.close();
      child.kill();
    },
  };
}

describe('email-mcp-server stdio integration', () => {
  it('handles initialize, tools/list, and all email tools end-to-end', async () => {
    const client = createMcpClient();
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'email-mcp-test-'));

    try {
      const init = await client.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
      });
      assert.equal(init.result.serverInfo.name, 'email-mcp-server');
      assert.equal(init.result.protocolVersion, '2024-11-05');
      client.notify('notifications/initialized');

      const list = await client.request('tools/list');
      const toolNames = list.result.tools.map((t) => t.name).sort();
      assert.deepEqual(toolNames, [
        'anonymize_email',
        'decode_mime',
        'delivery_report',
        'extract_attachment',
        'parse_email',
        'preview_email',
      ]);

      // parse_email
      const parsedResp = await client.request('tools/call', {
        name: 'parse_email',
        arguments: { content: SAMPLE_EMAIL },
      });
      assert.ok(!parsedResp.result.isError);
      const parsedData = JSON.parse(parsedResp.result.content[0].text);
      assert.equal(parsedData.messageCount, 1);
      assert.equal(parsedData.messages[0].subject, 'Quarterly Report ✓');
      assert.equal(parsedData.messages[0].attachments.length, 1);
      assert.equal(parsedData.messages[0].attachments[0].filename, 'notes.txt');

      // delivery_report
      const reportResp = await client.request('tools/call', {
        name: 'delivery_report',
        arguments: { content: SAMPLE_EMAIL, format: 'markdown' },
      });
      assert.ok(!reportResp.result.isError);
      assert.match(reportResp.result.content[0].text, /mx\.company\.org/);
      assert.match(reportResp.result.content[0].text, /```mermaid/);

      // anonymize_email
      const anonResp = await client.request('tools/call', {
        name: 'anonymize_email',
        arguments: { content: SAMPLE_EMAIL },
      });
      assert.ok(!anonResp.result.isError);
      const anonData = JSON.parse(anonResp.result.content[0].text);
      assert.ok(anonData.stats.addresses >= 2);
      assert.ok(!anonData.text.includes('bob@company.org'));

      // decode_mime
      const decResp = await client.request('tools/call', {
        name: 'decode_mime',
        arguments: { text: '=?UTF-8?Q?Hello_=E2=9C=93?=', encoding: 'encoded-words' },
      });
      assert.equal(decResp.result.content[0].text, 'Hello ✓');

      // preview_email (sanitizes script and event handlers)
      const prevResp = await client.request('tools/call', {
        name: 'preview_email',
        arguments: { content: SAMPLE_EMAIL },
      });
      const prevData = JSON.parse(prevResp.result.content[0].text);
      assert.ok(!prevData.bodyHtml.includes('<script'));
      assert.ok(!prevData.bodyHtml.includes('onclick'));
      assert.ok(prevData.bodyHtml.includes('Hello Bob!'));

      // extract_attachment (inspect + save non-clobbering)
      const extInspect = await client.request('tools/call', {
        name: 'extract_attachment',
        arguments: { content: SAMPLE_EMAIL, attachment_index: 0 },
      });
      const extInfo = JSON.parse(extInspect.result.content[0].text);
      assert.equal(extInfo.filename, 'notes.txt');
      assert.equal(extInfo.textPreview, 'Hello from attachment!');

      const extendedEmail = SAMPLE_EMAIL
        .replace('text/plain; name="notes.txt"', 'text/plain')
        .replace('filename="notes.txt"', "filename*=UTF-8''meeting%20notes.txt");
      const extEncoded = await client.request('tools/call', {
        name: 'extract_attachment',
        arguments: { content: extendedEmail, attachment_index: 0 },
      });
      const encodedInfo = JSON.parse(extEncoded.result.content[0].text);
      assert.equal(encodedInfo.filename, 'meeting notes.txt');
      assert.equal(encodedInfo.textPreview, 'Hello from attachment!');

      const extSave = await client.request('tools/call', {
        name: 'extract_attachment',
        arguments: { content: SAMPLE_EMAIL, attachment_index: 0, output_dir: tmpDir },
      });
      const savedInfo = JSON.parse(extSave.result.content[0].text);
      assert.equal(await fs.readFile(savedInfo.savedPath, 'utf8'), 'Hello from attachment!');
    } finally {
      client.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
