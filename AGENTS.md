# AGENTS.md

This document provides operational context, technical constraints, testing protocols, and contribution rules for AI coding agents (such as GitHub Copilot, Claude Code, Cursor, Windsurf, Aider, Codex, and Antigravity) working in this repository.

## Project Overview

`email-language-server` is a zero-runtime-dependency, editor-agnostic **Language Server Protocol (LSP)** and **Model Context Protocol (MCP)** server for raw email files (`.eml`, `.mbox`, `.mbx`, `.mboxz`, `.msg`) based on **RFC 5322**, **RFC 2045–2049 (MIME)**, and **RFC 2047 (Encoded-Words)**.

### Key Components

- `src/`: TypeScript LSP and MCP server sources (`server.ts`, `mcpServer.ts`, `lspTransport.ts`, `lspTypes.ts`, `emailParser.ts`, `navigation.ts`, `hoverHelpers.ts`, `codeActions.ts`, `emailTransforms.ts`, `commands.ts`, `deliveryReport.ts`, `anonymizer.ts`, `previewHtml.ts`, `index.ts`).
- `esbuild.mjs`: Bundles the standalone Node.js CLIs (`dist/email-language-server.cjs`, `dist/email-mcp-server.cjs`) and ESM library (`dist/lib.mjs`) with zero runtime dependencies.
- `tests/`: Node.js native test suite (`tests/*.test.mjs`) covering unit tests and end-to-end stdio JSON-RPC LSP and MCP integration tests.
- `fixtures/emails/`: Centralized raw email fixture corpus synced from [`mariozaizar/emails`](https://github.com/mariozaizar/emails) via `./scripts/sync_fixtures.sh`.
- `docs/`: Zero-dependency GitHub Pages promotional landing page (`https://mariozaizar.github.io/email-language-server/`).

### Technical Constraints & Testing Protocol

- **Zero runtime dependencies**: Keep `package.json` free of runtime `dependencies` so `dist/email-language-server.cjs` remains a single self-contained Node.js bundle.
- **Linear-time & ReDoS-safe parsing**: Avoid unbounded quantifier nesting or overlapping regex alternations in TypeScript parsers and transforms; cap header scanning on large `.eml` files so multi-MB Base64 attachments never stall the LSP server.
- **Security & Escaping**:
  - Sanitize untrusted HTML in `src/previewHtml.ts` (strip `<script>`, `<iframe>`, `<object>`, and `on*` handlers; block remote images by default).
  - Escape untrusted email headers and Base64 text before rendering in Markdown hovers or Mermaid delivery reports (prevent code-fence breakouts).
  - Sanitize attachment filenames in `src/commands.ts` to prevent path traversal and never overwrite existing files.
- **Required verification**:
  - `npm test` (runs `tsc --noEmit`, `node esbuild.mjs`, and `node --test tests/*.test.mjs`).

## Pull Request & Contribution Rules

- **AI Contribution Policy**: All AI-assisted contributions must follow [AI_POLICY.md](AI_POLICY.md) (human accountability, local verification, human communication, and no unattended bot submissions).
- **Branch Protection & Direct Pushes**: AI agents must **never** push commits directly to the default branch (`main`). All work must be developed on a dedicated feature or topic branch and submitted via a Pull Request.
- **No Self-Merging**: AI agents must **never** merge Pull Requests into the default branch (`main`). PR reviews, approvals, and merging are strictly reserved for human maintainers, as merging to `main` automatically triggers `.github/workflows/release.yml` to tag and publish the release with `email-language-server.cjs`.
- **Focused Scope**: Keep changes focused on a single feature, bug fix, or enhancement.
- **Changelog & Full Release Preparation**:
  - AI agents **must** do all the work required to prepare a complete release in their PRs.
  - Determine and propose the appropriate [Semantic Versioning](https://semver.org/) bump (`package.json`, `package-lock.json`, `src/server.ts`, and `CHANGELOG.md`).
  - Stage the proposed version directly in `CHANGELOG.md` with today's date in `YYYY-MM-DD`, document all added/changed/fixed items under standard subheadings, and update the comparison links at the bottom of `CHANGELOG.md`.
- **Security**: Never file public issues or PRs for security vulnerabilities or ReDoS exploits. Refer to `SECURITY.md` for private disclosure via GitHub Security Advisories.
