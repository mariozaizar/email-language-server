# email-language-server

Zero-runtime-dependency, editor-agnostic **Language Server Protocol (LSP)** server for raw email files (`.eml`, `.mbox`, `.mbx`, `.mboxz`, `.msg`) based on **RFC 5322**, **RFC 2045–2049 (MIME)**, and **RFC 2047 (Encoded-Words)**.

## Capabilities

- **Hierarchical Document Outline (`textDocument/documentSymbol`)**: Structured outline showing `Message-ID`, `Multipart`, `Part`, `Attachment` (with filenames), and MBOX message trees.
- **LSP Code Folding (`textDocument/foldingRange`)**: Non-indented folding for MBOX messages, header blocks, MIME parts, and Base64 payloads.
- **Cross-File `Message-ID` Search (`workspace/symbol`)**: Workspace-wide `Message-ID` lookup using a capped header-only scanner.
- **Dynamic Template Completions (`textDocument/completion`)**: `email-template-plain-text`, `email-template-html`, and `email-template-multipart` completions with live UTC `Date:` and unique `Message-ID:` headers.
- **Rich Hover Previews (`textDocument/hover`)**:
  - Timestamps (`Date:`, `Received:`, MBOX) → local time & relative time
  - RFC 2047 encoded-words → decoded Unicode, charset, and encoding metadata
  - Base64 blocks → decoded text (first 100 lines) or inline PNG/JPEG/GIF previews with dimensions
- **Code Actions (`textDocument/codeAction` & `workspace/executeCommand`)**:
  - In-place Base64, Quoted-Printable, and RFC 2047 encode/decode transforms
  - Save Attachment (non-clobbering extraction alongside the source file)
  - Generate Delivery Report (`email-delivery-report.md` with hop delay table and Mermaid charts)
  - Anonymize Email Addresses & Display Names
  - Preview Sanitized HTML Contents in Browser

## Usage

Run the single-file Node.js bundle over stdio:

```bash
node dist/email-language-server.cjs --stdio
```

## Development & Testing

```bash
npm install
npm test
```

## Releases

Tagged releases attach a self-contained `email-language-server.cjs` bundle and `email-language-server.cjs.sha256` checksum for direct consumption by editor extensions such as **[zed-email](https://github.com/mariozaizar/zed-email)**.

## Ecosystem

- **[zed-email](https://github.com/mariozaizar/zed-email)** — Zed editor extension
- **[tree-sitter-email](https://github.com/mariozaizar/tree-sitter-email)** — Tree-sitter grammar and C external scanner
- **[emails](https://github.com/mariozaizar/emails)** — Shared raw email fixture corpus

## License

[MIT](LICENSE.md)
