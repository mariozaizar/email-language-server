# email-language-server

A zero-runtime-dependency, editor-agnostic **Language Server Protocol (LSP)** and **Model Context Protocol (MCP)** server for raw email files (`.eml`, `.mbox`, `.mbx`, `.mboxz`, `.msg`), built on **RFC 5322**, **MIME**, and **RFC 2047**.

![email-language-server preview](.github/social.png)

## Features

- Built-in navigation and code folding.
- Hover previews and sanitized browser preview.
- Decoding and encoding commands.
- Save attachments to files.
- Delivery reports.
- Email address anonymization.
- Ready-to-use email templates.
- Zero-dependency stdio MCP server (`email-mcp-server.cjs`) and library exports.

## Ecosystem

`email-language-server` provides the interactive intelligence layer of a modular email tooling stack where each repository has one focused responsibility:

```mermaid
flowchart LR
  Grammar["tree-sitter-email (Grammar & Queries)"] --> Email["Email"]
  LSP["email-language-server (LSP Server)"] --> Email
  Ext["zed-email (Zed Extension)"] --> Email
```

- **[email-language-server](https://github.com/mariozaizar/email-language-server)** *(this repo)*: Editor-agnostic LSP server adding outline navigation, LSP folding, `Message-ID` search, hovers, in-place decoders, attachment export, delivery reports, anonymization, and sanitized HTML preview.
- **[tree-sitter-email](https://github.com/mariozaizar/tree-sitter-email)**: Linear-time Tree-sitter grammar and Wasm-compatible C external scanner for syntax trees, highlighting, and embedded injections.
- **[zed-email](https://github.com/mariozaizar/zed-email)**: Thin Zed editor extension that wires `tree-sitter-email`, `email-language-server`, and email snippets together out of the box.
- **[emails](https://github.com/mariozaizar/emails)**: Shared corpus of sanitized `.eml`/`.mbox` fixtures used to test all repositories.

### Getting Started

`email-language-server` is already integrated with our **[zed-email](https://mariozaizar.github.io/zed-email/)** extension: install `zed-email` in Zed and it downloads and runs the language server automatically.

To use `email-language-server` standalone over stdio or with other LSP editors (Neovim, Helix, Emacs), follow **[INSTALL.md](INSTALL.md)**.

## Development & Testing

```bash
npm install
npm test
```

## References

- **Website**: [mariozaizar.github.io/email-language-server](https://mariozaizar.github.io/email-language-server/)
- **Documentation**:
  - [INSTALL.md](INSTALL.md)
  - [CHANGELOG.md](CHANGELOG.md)
  - [CONTRIBUTING.md](CONTRIBUTING.md)
  - [RELEASE.md](RELEASE.md)
  - [AGENTS.md](AGENTS.md)
- **Community & Policies**:
  - [SECURITY.md](SECURITY.md)
  - [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
  - [LICENSE.md](LICENSE.md)
- **Sibling Packages**:
  - [zed-email](https://github.com/mariozaizar/zed-email) *(Zed extension)*
  - [tree-sitter-email](https://github.com/mariozaizar/tree-sitter-email) *(Tree-sitter grammar & external scanner)*
  - [vscode-email](https://github.com/mariozaizar/vscode-email) *(Visual Studio Code)*
  - [email.sublime-syntax](https://github.com/mariozaizar/email.sublime-syntax) *(Sublime Text 4 & `bat`)*
  - [eml-tmLanguage](https://github.com/mariozaizar/eml-tmLanguage) *(Sublime Text 3 & TextMate 2)*
  - [language-eml](https://github.com/mariozaizar/language-eml) *(Pulsar & Atom)*
  - [emails](https://github.com/mariozaizar/emails) *(Shared raw email fixture corpus)*
- **Created by**: [@mariozaizar](https://mariozaizar.github.io/mariozaizar/)
