import type { Readable, Writable } from 'node:stream';
import type { JsonRpcRequest, JsonRpcResponse } from './lspTypes.js';

const HEADER_DELIMITER = Buffer.from('\r\n\r\n', 'ascii');
const CONTENT_LENGTH_RE = /^Content-Length:\s*(\d+)\s*$/im;

/**
 * Byte-accurate JSON-RPC 2.0 stdio transport implementing LSP's
 * `Content-Length` framing.
 */
export class LspTransport {
  private buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  private nextRequestId = 1;

  constructor(
    private readonly input: Readable,
    private readonly output: Writable,
    private readonly onMessage: (msg: JsonRpcRequest) => void | Promise<void>
  ) {}

  start(): void {
    this.input.on('data', (chunk: Buffer | string) => {
      const incoming = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      this.buffer = Buffer.concat([this.buffer, incoming]);
      this.drain();
    });
  }

  private drain(): void {
    while (true) {
      const headerEnd = this.buffer.indexOf(HEADER_DELIMITER);
      if (headerEnd === -1) {
        return;
      }

      const headerText = this.buffer.subarray(0, headerEnd).toString('ascii');
      const match = CONTENT_LENGTH_RE.exec(headerText);
      if (!match) {
        // Malformed frame header: discard through delimiter and continue
        this.buffer = this.buffer.subarray(headerEnd + HEADER_DELIMITER.length);
        continue;
      }

      const contentLength = Number.parseInt(match[1], 10);
      const bodyStart = headerEnd + HEADER_DELIMITER.length;
      const bodyEnd = bodyStart + contentLength;
      if (this.buffer.length < bodyEnd) {
        return;
      }

      const payload = this.buffer.subarray(bodyStart, bodyEnd).toString('utf8');
      this.buffer = this.buffer.subarray(bodyEnd);

      try {
        const msg = JSON.parse(payload) as JsonRpcRequest;
        if (typeof msg.method === 'string') {
          void Promise.resolve(this.onMessage(msg));
        }
      } catch {
        // Ignore malformed JSON frames
      }
    }
  }

  private writeFrame(payload: object): void {
    const json = JSON.stringify(payload);
    const byteLength = Buffer.byteLength(json, 'utf8');
    const frame = `Content-Length: ${byteLength}\r\n\r\n${json}`;
    this.output.write(frame, 'utf8');
  }

  sendResponse(id: number | string | null, result: unknown): void {
    const response: JsonRpcResponse = {
      jsonrpc: '2.0',
      id,
      result,
    };
    this.writeFrame(response);
  }

  sendError(id: number | string | null, code: number, message: string): void {
    const response: JsonRpcResponse = {
      jsonrpc: '2.0',
      id,
      error: { code, message },
    };
    this.writeFrame(response);
  }

  sendNotification(method: string, params: unknown): void {
    this.writeFrame({
      jsonrpc: '2.0',
      method,
      params,
    });
  }

  sendRequest(method: string, params: unknown): number {
    const id = this.nextRequestId;
    this.nextRequestId += 1;
    this.writeFrame({
      jsonrpc: '2.0',
      id,
      method,
      params,
    });
    return id;
  }
}
