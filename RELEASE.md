# Release Process

`email-language-server` follows [Semantic Versioning (SemVer)](https://semver.org/). Releases are tagged and published automatically to GitHub Releases with the compiled `email-language-server.cjs` bundle and `email-language-server.cjs.sha256` checksum attached.

## External Pull Requests

1. **Merge Cleanly**: Review and merge external PRs directly into `main` without asking contributors to edit `CHANGELOG.md` or version files.
2. **Curate the Release**: Follow up with a release preparation PR that bumps `version` in `package.json`, `package-lock.json`, and `src/server.ts`, and updates `CHANGELOG.md` (with contributor credit).

## Pre-Release Checklist

1. **Update Version**: Bump `version` to `X.Y.Z` in `package.json`, `package-lock.json`, and `src/server.ts` (`serverInfo.version`).
2. **Update `CHANGELOG.md`**: Move unreleased entries into a new `## [X.Y.Z] - YYYY-MM-DD` section and update the comparison links at the bottom.
3. **Verify Checks**: Run `npm test` (`tsc --noEmit`, `esbuild`, and all unit + stdio LSP tests).
4. **Merge to `main`**: Merging the PR triggers `.github/workflows/release.yml`.

## Automated Release

When a PR introducing a new version heading in `CHANGELOG.md` is merged into `main`, GitHub Actions (`.github/workflows/release.yml`) automatically:

- Detects the new version and confirms no matching tag exists yet.
- Extracts the release notes for that version from `CHANGELOG.md`.
- Creates and pushes the annotated `vX.Y.Z` tag.
- Builds and tests `dist/email-language-server.cjs`, computes `email-language-server.cjs.sha256`, and publishes the **GitHub Release** with both assets attached.

If no new version is declared (or the tag already exists), the workflow skips cleanly.
