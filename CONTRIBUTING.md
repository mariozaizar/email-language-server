# Contributing

Thank you for considering contributing to `email-language-server`!

## Development Setup

1. Clone the repository and create a feature branch from `main`:
   ```bash
   git clone https://github.com/mariozaizar/email-language-server.git
   cd email-language-server
   git checkout -b feat/your-change
   ```
2. Install devDependencies (`typescript`, `esbuild`, `@types/node`):
   ```bash
   npm install
   ```

## Testing & Verifying Changes

Run type checking, bundling (`dist/email-language-server.cjs` and `dist/lib.mjs`), and the full unit + stdio LSP test suite:

```bash
npm test
```

## Code of Conduct

This project adheres to the Contributor Covenant Code of Conduct. By participating, you are expected to uphold this code. Please review [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for details.

## AI Contribution Policy

AI-assisted contributions are welcome when backed by human review, local verification, and human communication; unattended automated pull requests are not permitted. See [AI_POLICY.md](AI_POLICY.md) and [AGENTS.md](AGENTS.md) for details.

## Security Vulnerabilities

If you discover a potential security vulnerability, please do not open a public issue. Refer to our [Security Policy](SECURITY.md) for instructions on confidential disclosure.

## Submitting Pull Requests

1. Create a feature branch from `main`.
2. Keep PRs focused on a single change or fix.
3. Add or update unit and stdio LSP tests under `tests/`.
4. Keep runtime dependencies at zero so `dist/email-language-server.cjs` remains self-contained.
5. Fill out the [Pull Request Template](.github/PULL_REQUEST_TEMPLATE.md).

### Pull Request Lifecycle & Review Strategy

To keep contribution simple and welcoming for external contributors:
- **Focus purely on code & tests**: External contributors do not need to edit `CHANGELOG.md` or manage version tags in their PR.
- **Clean Merge**: Maintainers review and merge PRs directly into `main` as-is, preserving full commit authorship.
- **Release Tracking**: Maintainers curate `CHANGELOG.md`, credits, and release versions on `main` following merge.

## Release Process

For versioning conventions, changelog management, and automated release asset publishing, see [RELEASE.md](RELEASE.md).

## References

- [Language Server Protocol Specification (3.17)](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/)
- [RFC 5322: Internet Message Format](https://tools.ietf.org/html/rfc5322)
- [RFC 2045: MIME Part One](https://tools.ietf.org/html/rfc2045)
- [RFC 2047: MIME Message Header Extensions for Non-ASCII Text](https://tools.ietf.org/html/rfc2047)
