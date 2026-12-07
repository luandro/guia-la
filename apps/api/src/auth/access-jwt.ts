import type { AccessConfig } from "./access-config";
import { decodeBase64Url } from "./base64url";
import type { KeySource } from "./jwks";

export type AccessJwtResult =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly reason: string };

/** A compact serialization is at most this many bytes. */
const MAX_TOKEN_BYTES = 8192;
/** The SMTP path limit; editor_roles stores the same bound. */
const MAX_EMAIL_CHARS = 254;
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

/** The audience claim names `audience`: a string, or one member of an array. */
function hasAudience(aud: unknown, audience: string): boolean {
  return aud === audience || (Array.isArray(aud) && aud.includes(audience));
}

/**
 * Verifies one Cloudflare Access JWT and returns who it is for. Each refusal
 * carries a fixed internal reason for the auth log; it never reaches a client,
 * which only ever learns "401". The order is the point: nothing in the payload
 * is read before the signature is verified, and no key is looked up before the
 * header is exactly what an Access token's header may be.
 */
export async function verifyAccessJwt(
  token: unknown,
  cfg: AccessConfig,
  keys: KeySource,
  now: number,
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

  const key = await keys.getKey(kid);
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
    !claim.includes("@")
  ) {
    return refused("email");
  }
  // editor_roles stores emails trimmed and lowercased: the lookup key is that form.
  const email = claim.trim().toLowerCase();
  const at = email.indexOf("@");
  if (at < 1 || at === email.length - 1) return refused("email");
  return { ok: true, email };
}
