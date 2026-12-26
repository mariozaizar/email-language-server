# Installation & Integration

`email-language-server` ships as three zero-runtime-dependency artifacts on [GitHub Releases](https://github.com/mariozaizar/email-language-server/releases):

- **`email-language-server.cjs`**: Standalone LSP 3.17 stdio server.
- **`email-mcp-server.cjs`**: Standalone MCP stdio server for AI agents.
- **`email-language-server-X.Y.Z.tgz`**: ESM library package (`dist/lib.mjs` + TypeScript declarations) for Node.js/TypeScript consumers.

## Ready-to-Use Integrations

If you use one of the supported editors or AI agents below, install its extension or plugin and `email-language-server` is bundled or downloaded automatically:

- **[vscode-email](https://mariozaizar.github.io/vscode-email/)** *(Core Library)*: Visual Studio Code extension bundling the shared TypeScript engine.
- **[zed-email](https://mariozaizar.github.io/zed-email/)** *(LSP Server)*: Zed extension that downloads and runs `email-language-server.cjs` automatically.
- **[jetbrains-email](https://mariozaizar.github.io/jetbrains-email/)** *(LSP Server)*: JetBrains IntelliJ Platform plugin integrating `email-language-server.cjs` via the native LSP API.
- **[antigravity-email](https://mariozaizar.github.io/antigravity-email/)** *(MCP Server)*: Google Antigravity plugin launching `email-mcp-server.cjs` over stdio.
- **[grok-email](https://mariozaizar.github.io/grok-email/)** *(LSP & MCP)*: Grok Build plugin wiring both `email-language-server.cjs` and `email-mcp-server.cjs`.

### Optional Zed Configuration

Optional Zed `settings.json` configuration for `email-language-server`:

```json
{
  "languages": {
    "Email": {
      "document_symbols": "on",
      "document_folding_ranges": "on"
    }
  },
  "lsp": {
    "email-language-server": {
      "settings": {
        "hover": {
          "enabled": true,
          "inlineImages": true,
          "inlineImageFormats": ["image/png"]
        },
        "preview": {
          "allowRemoteImages": false
        }
      }
    }
  }
}
```

## Standalone Download & Stdio Usage

Requires **Node.js 20+**. Download `email-language-server.cjs` (LSP) or `email-mcp-server.cjs` (MCP) from [GitHub Releases](https://github.com/mariozaizar/email-language-server/releases) and verify against the attached `.sha256` checksum files.

Both bundles are JSON-RPC stdio servers intended to be spawned by an LSP editor or MCP host:

```bash
# Language Server Protocol (LSP 3.17 over stdio)
node email-language-server.cjs --stdio

# Model Context Protocol (MCP over stdio)
node email-mcp-server.cjs
```

## JavaScript / TypeScript Library

To import the shared RFC 5322, MIME, and MBOX parser, hover helpers, transforms, delivery report builder, anonymizer, and HTML preview sanitizer directly in a Node.js or TypeScript project, install the versioned tarball from [GitHub Releases](https://github.com/mariozaizar/email-language-server/releases):

```bash
npm install https://github.com/mariozaizar/email-language-server/releases/download/v0.4.1/email-language-server-0.4.1.tgz
```

```ts
import {
  parseEmailDocument,
  buildDocumentSymbols,
  anonymizeEmailDocument,
} from 'email-language-server';
```

## MCP Clients & AI Agents

Any MCP-compatible client can run `email-mcp-server.cjs` as a local `stdio` server:

```json
{
  "mcpServers": {
    "email": {
      "command": "node",
      "args": ["/path/to/email-mcp-server.cjs"]
    }
  }
}
```

Exposed tools: `parse_email`, `delivery_report`, `anonymize_email`, `decode_mime`, `extract_attachment`, and `preview_email`.

## Other LSP Editors

Any editor supporting **LSP 3.17 over stdio** can run `email-language-server`:

- **Neovim (`nvim-lspconfig` / `vim.lsp.start`)**: Configure `cmd = { "node", "/path/to/email-language-server.cjs", "--stdio" }` for `email` / `eml` filetypes.
- **Helix (`languages.toml`)**:
  ```toml
  [language-server.email-language-server]
  command = "node"
  args = ["/path/to/email-language-server.cjs", "--stdio"]
  ```
- **Emacs (`eglot` / `lsp-mode`)**: Register `("node" "/path/to/email-language-server.cjs" "--stdio")` as the server program for email major modes.

## Building from Source & Testing

```bash
git clone https://github.com/mariozaizar/email-language-server.git
cd email-language-server
npm install
npm test
```

The single-file bundles are emitted to `dist/email-language-server.cjs`, `dist/email-mcp-server.cjs`, and `dist/lib.mjs` (with declarations in `dist/types/`).
