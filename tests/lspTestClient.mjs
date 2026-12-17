import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_BIN = join(fileURLToPath(new URL('..', import.meta.url)), 'dist', 'email-language-server.cjs');
const HEADER_DELIM = Buffer.from('\r\n\r\n', 'ascii');
const CONTENT_LENGTH_RE = /^Content-Length:\s*(\d+)\s*$/im;

/**
 * Minimal JSON-RPC 2.0 stdio LSP test client spawning `dist/email-language-server.cjs`.
 */
export class LspTestClient {
  constructor() {
    this.proc = spawn(process.execPath, [SERVER_BIN, '--stdio'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.nextId = 1;
    this.pending = new Map();
    this.notifications = [];
    this.serverRequests = [];
    this.buffer = Buffer.alloc(0);

    this.proc.stdout.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.#drain();
    });
  }

  #drain() {
    while (true) {
      const headerEnd = this.buffer.indexOf(HEADER_DELIM);
      if (headerEnd === -1) {
        return;
      }
      const headerText = this.buffer.subarray(0, headerEnd).toString('ascii');
      const match = CONTENT_LENGTH_RE.exec(headerText);
      if (!match) {
        this.buffer = this.buffer.subarray(headerEnd + HEADER_DELIM.length);
        continue;
      }
      const len = Number.parseInt(match[1], 10);
      const bodyStart = headerEnd + HEADER_DELIM.length;
      const bodyEnd = bodyStart + len;
      if (this.buffer.length < bodyEnd) {
        return;
      }
      const payload = this.buffer.subarray(bodyStart, bodyEnd).toString('utf8');
      this.buffer = this.buffer.subarray(bodyEnd);

      const msg = JSON.parse(payload);
      if (msg.id !== undefined && !msg.method && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`LSP error ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
      } else if (msg.id !== undefined && msg.method) {
        this.serverRequests.push(msg);
      } else if (msg.method) {
        this.notifications.push(msg);
      }
    }
  }

  #send(payload) {
    const json = JSON.stringify(payload);
    const len = Buffer.byteLength(json, 'utf8');
    this.proc.stdin.write(`Content-Length: ${len}\r\n\r\n${json}`, 'utf8');
  }

  request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.#send({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method, params = {}) {
    this.#send({ jsonrpc: '2.0', method, params });
  }

  async initialize(rootUri = null, initializationOptions = {}) {
    const res = await this.request('initialize', {
      processId: process.pid,
      rootUri,
      capabilities: {},
      initializationOptions,
    });
    this.notify('initialized', {});
    return res;
  }

  openDocument(uri, text) {
    this.notify('textDocument/didOpen', {
      textDocument: {
        uri,
        languageId: 'email',
        version: 1,
        text,
      },
    });
  }

  async close() {
    try {
      await this.request('shutdown', null);
      this.notify('exit', null);
    } finally {
      this.proc.kill();
    }
  }
}
