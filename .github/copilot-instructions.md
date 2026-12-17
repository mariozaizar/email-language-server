# GitHub Copilot Instructions

These instructions guide GitHub Copilot (Workspace, IDE chat, code completion, and PR reviews) for `email-language-server`.

For complete operational details, test commands, and architectural constraints, refer to [AGENTS.md](../AGENTS.md).

## Key Conventions

1. **Zero Runtime Dependencies**:
   - Keep `package.json` free of runtime `dependencies` so `dist/email-language-server.cjs` builds as a single self-contained Node.js bundle.

2. **Linear-Time Parsing & Security**:
   - Avoid backtracking regexes and cap header scanning on large `.eml` files.
   - Always sanitize untrusted email HTML in `src/previewHtml.ts`, escape untrusted headers/text in Markdown hovers and Mermaid reports, and sanitize attachment filenames in `src/commands.ts`.

3. **Code Style & Formatting**:
   - TypeScript, JavaScript, JSON, Markdown, and YAML: 2-space indentation, Unix `LF` line endings.

4. **Testing & Verification**:
   - Run `npm test` (`tsc --noEmit`, `esbuild`, and `node --test tests/*.test.mjs`).

5. **PR & Versioning Guidelines**:
   - Never push commits directly to `main` or merge PRs; all work must go through a branch PR reviewed and merged by human maintainers.
   - Perform end-to-end release preparation for every PR: bump SemVer in `package.json`, `package-lock.json`, and `src/server.ts`, and stage the version in `CHANGELOG.md` with today's date (`YYYY-MM-DD`).
