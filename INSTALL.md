# Installation & Usage

`email-language-server` works best with our **[zed-email](https://mariozaizar.github.io/zed-email/)** extension (which downloads and runs it automatically), and can also be used standalone with any LSP-capable editor or over stdio.

## Zed (Recommended)

Install **[zed-email](https://mariozaizar.github.io/zed-email/)**, which automatically downloads the latest `email-language-server.cjs` bundle from GitHub Releases and configures it for `.eml`, `.mbox`, `.mbx`, `.mboxz`, and `.msg` files.

Optional Zed `settings.json` configuration:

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
          "enabled": true
        },
        "preview": {
          "allowRemoteImages": false
        }
      }
    }
  }
}
```

## Standalone Download & CLI Usage

Requires **Node.js 20+**. Download `email-language-server.cjs` (LSP) or `email-mcp-server.cjs` (MCP) from [GitHub Releases](https://github.com/mariozaizar/email-language-server/releases) and launch over stdio:

```bash
# Language Server Protocol (LSP 3.17)
node email-language-server.cjs --stdio

# Model Context Protocol (MCP stdio server)
node email-mcp-server.cjs
```

You can verify downloads against the `email-language-server.cjs.sha256` and `email-mcp-server.cjs.sha256` checksums attached to each release.

## MCP Clients & AI Agents

Any MCP-compatible client can run `email-mcp-server.cjs` as a local `stdio` server:

```json
{
  "mcpServers": {
    "email-toolkit": {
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

The single-file bundles are emitted to `dist/email-language-server.cjs` and `dist/email-mcp-server.cjs`.
