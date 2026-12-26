# TODO

Planned features, improvements, and tracked bugs for `email-language-server`.

## Navigation & Folding

- [ ] Remove full header-block folding in `computeEmailFoldingRanges`, keeping code folding focused on MIME sections, Base64 payloads, and individual MBOX messages.

## Bugs

- [ ] Strip the RFC 2231 `charset'lang'` prefix (e.g. `UTF-8''`) from `filename*=` parameters when extracting attachments (`Save Attachment` / `extract_attachment`).
- [ ] Strip RFC 5322 `(...)` comments before matching `from`/`by`/`with` clauses when parsing `Received:` headers for delivery reports.
