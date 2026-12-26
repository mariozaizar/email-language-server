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

## Consumers

- [vscode-email](https://github.com/mariozaizar/vscode-email)
- [zed-email](https://github.com/mariozaizar/zed-email)
- [jetbrains-email](https://github.com/mariozaizar/jetbrains-email)
- [antigravity-email](https://github.com/mariozaizar/antigravity-email)
- [grok-email](https://github.com/mariozaizar/grok-email)

### Getting Started

Install any of the consumer extensions or plugins above to use `email-language-server` automatically, or run it standalone over stdio with other LSP editors (Neovim, Helix, Emacs) and MCP clients by following **[INSTALL.md](INSTALL.md)**.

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
  - [vscode-email](https://github.com/mariozaizar/vscode-email) *(Visual Studio Code)*
  - [zed-email](https://github.com/mariozaizar/zed-email) *(Zed extension)*
  - [jetbrains-email](https://github.com/mariozaizar/jetbrains-email) *(JetBrains IDEs)*
  - [antigravity-email](https://github.com/mariozaizar/antigravity-email) *(Google Antigravity)*
  - [grok-email](https://github.com/mariozaizar/grok-email) *(Grok Build)*
  - [tree-sitter-email](https://github.com/mariozaizar/tree-sitter-email) *(Tree-sitter grammar & external scanner)*
  - [email.sublime-syntax](https://github.com/mariozaizar/email.sublime-syntax) *(Sublime Text 4 & `bat`)*
  - [eml-tmLanguage](https://github.com/mariozaizar/eml-tmLanguage) *(Sublime Text 3 & TextMate 2)*
  - [language-eml](https://github.com/mariozaizar/language-eml) *(Pulsar & Atom)*
  - [emails](https://github.com/mariozaizar/emails) *(Shared raw email fixture corpus)*
- **Created by**: [@mariozaizar](https://mariozaizar.github.io/mariozaizar/)
