/**
 * Strict base64url (RFC 4648 section 5) for JWT segments and JWK fields: no
 * padding, no whitespace, a length that is not 1 modulo 4, and no stray bits
 * in the last character. Spelled out on the alphabet rather than through
 * atob, which accepts padding and silently skips characters it does not know.
 */

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const SEGMENT = /^[A-Za-z0-9_-]+$/;
const VALUE = new Map(
  [...ALPHABET].map((char, value) => [char, value] as const),
);

/** Bytes as unpadded base64url. */
export function encodeBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += ALPHABET[a >> 2];
    out += ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) {
      out += ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)];
    }
    if (c !== undefined) out += ALPHABET[c & 63];
  }
  return out;
}

/**
 * The bytes of a base64url segment, or null when it is not one. Re-encoding
 * what was decoded and comparing is what refuses the non-canonical forms.
 */
export function decodeBase64Url(
  segment: string,
): Uint8Array<ArrayBuffer> | null {
  if (!SEGMENT.test(segment) || segment.length % 4 === 1) return null;
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of segment) {
    const value = VALUE.get(char);
    if (value === undefined) return null;
    buffer = ((buffer << 6) | value) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  const bytes = Uint8Array.from(out);
  return encodeBase64Url(bytes) === segment ? bytes : null;
}
