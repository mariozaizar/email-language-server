# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.2] - 2026-12-26

### Fixed

- Decode RFC 2231 `filename*` and `name*` attachment parameters using their declared charset before saving or returning the filename.

## [0.4.1] - 2026-12-26

### Changed

- **Documentation & Landing Page (`README.md`, `INSTALL.md`, `docs/index.html`, `docs/styles.css`)**: Replaced the legacy 3-component `Ecosystem` section with a `Consumers` list in `README.md` and an updated 5-consumer ecosystem section on the landing page (`vscode-email`, `zed-email`, `jetbrains-email`, `antigravity-email`, and `grok-email`), refreshed hero/feature copy and CTAs, and updated `INSTALL.md` to cover all consumers and the TypeScript/ESM library package.

### Removed

- **`TODO.md`**: Migrated all remaining tracked items to GitHub Issues ([#16](https://github.com/mariozaizar/email-language-server/issues/16), [#17](https://github.com/mariozaizar/email-language-server/issues/17), [#18](https://github.com/mariozaizar/email-language-server/issues/18)) and removed `TODO.md`.

## [0.4.0] - 2026-12-26

### Added

- **Per-Format Inline Image Hover Configuration (`src/hoverHelpers.ts`, `src/server.ts`)**: Added `inlineImageFormats` to `Base64HoverOptions` and `hover.inlineImageFormats` to LSP settings, along with `DEFAULT_LIBRARY_INLINE_IMAGE_FORMATS` (`['image/png', 'image/jpeg', 'image/gif']`) and `DEFAULT_LSP_INLINE_IMAGE_FORMATS` (`['image/png']`).

### Changed

- **LSP Default Inline Image Hover**: Restored `hover.inlineImages: true` as the LSP default with `hover.inlineImageFormats: ['image/png']`, so PNG previews render inline out of the box in Zed and JetBrains while non-enabled formats (`JPEG`, `GIF`, `WebP`, `BMP`, `ICO`, `SVG`) show clean metadata and action notices without broken `data:` links. Clients such as `jetbrains-email` (`['image/png', 'image/gif']`) can configure their supported MIME types via `initializationOptions` or `workspace/didChangeConfiguration`.

## [0.3.1] - 2026-12-26

### Fixed

- **LSP Base64 Image Hover (`src/hoverHelpers.ts`, `src/server.ts`)**: Added `inlineImages` option to `Base64HoverOptions` (default `true` for library callers such as `vscode-email`) and `hover.inlineImages` LSP setting (default `false` in `email-language-server`). Clients such as Zed that do not render `data:` URI images inside LSP hover popovers now receive clean image metadata and action hints instead of a broken clickable `data:` link.

## [0.3.0] - 2026-12-26

### Added

- **Extended Image Format Notices in Base64 Hover (`src/hoverHelpers.ts`)**: Added magic-byte and dimension detection for `WebP` (`VP8`, `VP8L`, `VP8X`), `BMP` (`BITMAPINFOHEADER`, `BITMAPCOREHEADER`), `ICO`/`CUR`, and `SVG` payloads in `buildBase64Hover`, displaying a concise format notice (with MIME type, pixel dimensions when available, byte size, and save-attachment hint) instead of falling back to generic binary or raw text previews.

## [0.2.0] - 2026-12-25

### Added

- **Library Package Exports & TypeScript Declarations (`dist/lib.mjs`, `dist/types/index.d.ts`)**: Added `exports`, `main`, `types`, `files`, and `build:types` to `package.json` so Node.js/TypeScript consumers (such as `vscode-email`) can bundle the shared email engine directly with full type definitions and zero runtime dependencies.
- **GitHub Release Tarball (`email-language-server-0.2.0.tgz`)**: Updated `.github/workflows/release.yml` to publish `npm pack` tarballs and SHA-256 checksums alongside the standalone LSP and MCP bundles.
- **Editor-Neutral Preview & Hover Options**: Added `settingName`, `constrainWidth`, and `codeFontFamily` options to `buildEmailPreviewWebviewHtml` (`src/previewHtml.ts`) and `saveAttachmentAction` to `buildBase64Hover` (`src/hoverHelpers.ts`).

### Changed

- Renamed the preview wrapper CSS class from `.zed-email-preview-shell` to `.email-preview-shell` and updated default oversized-image and binary Base64 hover hints to editor-neutral wording.

## [0.1.0] - 2026-12-21

### Added

- **Zero-Dependency MCP Server (`dist/email-mcp-server.cjs`)**: Added a standalone stdio Model Context Protocol (MCP) server (`src/mcpServer.ts`) exposing `parse_email`, `delivery_report`, `anonymize_email`, `decode_mime`, `extract_attachment`, and `preview_email` tools for AI agent plugins (`antigravity-email`, `grok-email`, and other MCP hosts).
- **MCP Integration Tests (`tests/mcpServer.test.mjs`)**: Added end-to-end stdio JSON-RPC integration tests covering initialization, tool discovery, MIME/header parsing, Mermaid delivery reports, PII anonymization, HTML sanitization, and non-clobbering attachment extraction.
- **Release Asset**: Added `dist/email-mcp-server.cjs` and its SHA-256 checksum to `.github/workflows/release.yml` and `package.json` `bin`.

## [0.0.2] - 2026-12-17

### Added

- **GitHub Pages Site (`docs/`)**: Added a zero-dependency promotional landing page (`https://mariozaizar.github.io/email-language-server/`) featuring the Gmail Red Email Toolkit palette, light/dark theme toggle, LSP 3.17 capabilities preview, 8-card feature grid, and Email Toolkit ecosystem section.
- **Standalone Installation Guide (`INSTALL.md`)**: Documented Zed integration, standalone stdio CLI usage, Neovim/Helix/Emacs LSP setup, and building from source.
- **Social Preview Banner (`.github/social.png`)**: Added a `1280×640` Gmail Red social banner matching the Email Toolkit style.

### Changed

- Simplified and aligned `README.md` with [`zed-email`](https://github.com/mariozaizar/zed-email) and [`tree-sitter-email`](https://github.com/mariozaizar/tree-sitter-email), including the 3-component Email Toolkit ecosystem diagram, Getting Started guide, website link, and updated author portfolio URL.

## [0.0.1] - 2026-12-17

### Added

- **Initial Standalone Release (`v0.0.1`)**: Extracted `email-ls` from [`mariozaizar/zed-email`](https://github.com/mariozaizar/zed-email) and renamed to **`email-language-server`** (`dist/email-language-server.cjs`), providing linear-time RFC 5322 / MIME / MBOX parsing, document outline, LSP folding, workspace `Message-ID` search, template completions, hover previews, in-place decoders/encoders, attachment extraction, Mermaid delivery reports, anonymization, and sanitized HTML browser preview.

[Unreleased]: https://github.com/mariozaizar/email-language-server/compare/v0.4.2...HEAD
[0.4.2]: https://github.com/mariozaizar/email-language-server/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/mariozaizar/email-language-server/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/mariozaizar/email-language-server/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/mariozaizar/email-language-server/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/mariozaizar/email-language-server/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/mariozaizar/email-language-server/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/mariozaizar/email-language-server/compare/v0.0.2...v0.1.0
[0.0.2]: https://github.com/mariozaizar/email-language-server/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/mariozaizar/email-language-server/releases/tag/v0.0.1
