/**
 * Decode raw bytes using a MIME charset name (via Node's ICU TextDecoder)
 * with safe fallback to UTF-8 and Latin-1.
 */
export function decodeBytesWithCharset(bytes: Uint8Array, charset = 'utf-8'): string {
  const candidates = [charset.trim().toLowerCase(), 'utf-8', 'latin1'];
  for (const enc of candidates) {
    if (!enc) {
      continue;
    }
    try {
      const decoder = new TextDecoder(enc, { fatal: enc === 'utf-8' });
      return decoder.decode(bytes);
    } catch {
      continue;
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}
