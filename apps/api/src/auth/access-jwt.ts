import type { AccessConfig } from "./access-config";
import { decodeBase64Url } from "./base64url";
import type { KeySource, WaitUntil } from "./jwks";

export type AccessJwtResult =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly reason: string };

/** A compact serialization is at most this many bytes. */
const MAX_TOKEN_BYTES = 8192;
/** The SMTP path limit; editor_roles stores the same bound. */
const MAX_EMAIL_CHARS = 254;
/**
 * An email as this verifier reads it: printable ASCII and no space. Checked
 * before the claim is lowercased, because Unicode case folding could turn it
 * into another address (the Kelvin sign, U+212A, is a `k`) or make it longer
 * than the length just checked (the dotted capital I, U+0130, is two). Of
 * printable ASCII, lowercasing changes no character and no length.
 */
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;
/** How far the token's times may sit ahead of, or behind, the clock. */
const CLOCK_SKEW_MS = 60_000;
const MAX_KID_CHARS = 128;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The parsed JSON, or undefined when the bytes are not a UTF-8 JSON text. */
function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}

/**
 * The audience claim names `audience`: the string itself, or a member of an
 * array. Every member of that array must be a string, and there must be one.
 */
function hasAudience(aud: unknown, audience: string): boolean {
  if (!Array.isArray(aud)) return aud === audience;
  return (
    aud.length > 0 &&
    aud.every((member) => typeof member === "string") &&
    aud.includes(audience)
  );
}

/**
 * Verifies one Cloudflare Access JWT and returns who it is for. Each refusal
 * carries a fixed internal reason for the auth log; it never reaches a client,
 * which only ever learns "401". The order is the point: nothing in the payload
 * is read before the signature is verified, and no key is looked up before the
 * header is exactly what an Access token's header may be. A keyset refresh
 * the lookup starts is handed to `waitUntil`, when the caller has one.
 */
export async function verifyAccessJwt(
  token: unknown,
  cfg: AccessConfig,
  keys: KeySource,
  now: number,
  waitUntil?: WaitUntil,
): Promise<AccessJwtResult> {
  const refused = (reason: string): AccessJwtResult => ({ ok: false, reason });

  if (typeof token !== "string") return refused("malformed");
  if (token.length > MAX_TOKEN_BYTES) return refused("oversize");
  const segments = token.split(".");
  if (segments.length !== 3) return refused("malformed");
  const [h, p, s] = segments as [string, string, string];
  const headerBytes = h === "" ? null : decodeBase64Url(h);
  const payloadBytes = p === "" ? null : decodeBase64Url(p);
  const signature = s === "" ? null : decodeBase64Url(s);
  if (headerBytes === null || payloadBytes === null || signature === null) {
    return refused("malformed");
  }

  // The header is read first: it picks the key and the algorithm.
  const header: unknown = parseJson(headerBytes);
  if (!isObject(header)) return refused("header");
  if (header.alg !== "RS256") return refused("alg");
  const kid = header.kid;
  if (typeof kid !== "string" || kid.length < 1 || kid.length > MAX_KID_CHARS) {
    return refused("kid");
  }
  if (header.typ !== undefined && header.typ !== "JWT") return refused("typ");
  if ("crit" in header) return refused("crit");

  const key = await keys.getKey(kid, waitUntil);
  if (key === null) return refused("unknown_kid");

  // RSASSA-PKCS1-v1_5 with SHA-256 over the ASCII bytes of "header.payload".
  const signed = new TextEncoder().encode(`${h}.${p}`);
  let authentic = false;
  try {
    authentic = await crypto.subtle.verify(
      { name: "RSASSA-PKCS1-v1_5" },
      key,
      signature,
      signed,
    );
  } catch {
    authentic = false;
  }
  if (!authentic) return refused("signature");

  // Only now is anything the token says about itself believed.
  const payload: unknown = parseJson(payloadBytes);
  if (!isObject(payload)) return refused("payload");
  if (payload.iss !== cfg.issuer) return refused("iss");
  if (!hasAudience(payload.aud, cfg.audience)) return refused("aud");
  const exp = payload.exp;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return refused("exp");
  if (now > exp * 1000 + CLOCK_SKEW_MS) return refused("expired");
  if ("nbf" in payload) {
    const nbf = payload.nbf;
    if (typeof nbf !== "number" || !Number.isFinite(nbf)) return refused("nbf");
    if (now < nbf * 1000 - CLOCK_SKEW_MS) return refused("nbf");
  }
  const claim = payload.email;
  if (
    typeof claim !== "string" ||
    claim.length > MAX_EMAIL_CHARS ||
    !PRINTABLE_ASCII.test(claim) ||
    !claim.includes("@")
  ) {
    return refused("email");
  }
  // editor_roles stores emails lowercased: the lookup key is that form. Of
  // printable ASCII there is no whitespace to trim, and no character that
  // lowercases into another address.
  const email = claim.toLowerCase();
  const at = email.indexOf("@");
  if (at < 1 || at === email.length - 1) return refused("email");
  return { ok: true, email };
}
