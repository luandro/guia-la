// TEST-ONLY: locally generated keys and a token signer for the 07-5 Access
// auth tests. Nothing here is a real Cloudflare value: the issuer and the
// audience are fakes, the keys exist only for this run, and no test contacts
// the issuer (the Worker entry is exercised with a stubbed global fetch).
import { staticKeySource } from "../../src/auth/jwks";
import type { KeySource } from "../../src/auth/jwks";

/** A fake team with the real Access domain shape. Never contacted. */
export const ISSUER = "https://guia-la-tests.cloudflareaccess.com";
/** A fake audience tag: 64 characters of [A-Za-z0-9], the real tag's shape. */
export const AUDIENCE = "fakeaudience" + "0".repeat(52);
/** The certs endpoint readAccessConfig derives from the fake issuer. */
export const CERTS_URL = ISSUER + "/cdn-cgi/access/certs";
/** The bindings that read the fake issuer and audience. */
export const BINDINGS = { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: AUDIENCE };
/** Where every test clock starts (the world's FIXED_NOW). */
export const NOW_MS = Date.parse("2026-12-06T12:00:00.000Z");
export const NOW_S = NOW_MS / 1000;

export type Claims = Record<string, unknown>;
/** Bytes WebCrypto accepts (TextEncoder's own type is wider than BufferSource). */
export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
export const ascii = (text: string): Bytes => encoder.encode(text) as Bytes;
/** base64url through Node, so fixtures never depend on the codec under test. */
export const b64url = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64url");
/** A JWT segment: base64url of the JSON. */
export const segment = (value: unknown): string =>
  b64url(ascii(JSON.stringify(value)));

export interface RsaTestKey {
  readonly kid: string;
  readonly publicKey: CryptoKey;
  /** The public key as the certs endpoint serves it. */
  readonly jwk: Record<string, unknown>;
  sign(data: Bytes): Promise<Bytes>;
}

export interface KeyRing {
  readonly keys: readonly RsaTestKey[];
  /** A JWKS document holding these public keys (or the given ones). */
  jwks(keys?: readonly RsaTestKey[]): { keys: Record<string, unknown>[] };
  /** A static key source of the ring, plus optional extra JWKs. */
  keySource(extra?: Record<string, unknown>[]): KeySource;
  /**
   * A token signed by `kid` (default the first key), carrying valid standard
   * claims. A claim set to undefined is left out of the payload.
   */
  token(claims?: Claims, header?: Claims, kid?: string): Promise<string>;
}

/** Valid claims for NOW_S, one hour of validity either side. */
export function standardClaims(): Claims {
  return {
    iss: ISSUER,
    aud: AUDIENCE,
    sub: "test-subject-0000",
    iat: NOW_S - 3600,
    nbf: NOW_S - 3600,
    exp: NOW_S + 3600,
    email: "editor@example.org",
  };
}

/** The public key as PEM, the text an algorithm-confusion attack signs with. */
export async function spkiPem(key: RsaTestKey): Promise<string> {
  const der = new Uint8Array(
    await crypto.subtle.exportKey("spki", key.publicKey),
  );
  const chars = String.fromCharCode(...der);
  return (
    "-----BEGIN PUBLIC KEY-----\n" +
    btoa(chars) +
    "\n-----END PUBLIC KEY-----\n"
  );
}

export async function rsaKey(
  kid: string,
  modulusLength = 2048,
): Promise<RsaTestKey> {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as Record<
    string,
    unknown
  >;
  return {
    kid,
    publicKey: pair.publicKey,
    jwk: { kty: "RSA", n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig" },
    sign: async (data) =>
      new Uint8Array(
        await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, data),
      ),
  };
}

/** An EC P-256 public key as a JWK: never usable for an Access token. */
export async function ecJwk(kid: string): Promise<Record<string, unknown>> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { ...jwk, kid, alg: "ES256", use: "sig" };
}

/** HMAC-SHA256 over the text, keyed with the secret: an HS256 signature. */
export async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    ascii(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return b64url(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, ascii(data))),
  );
}

/** An HS256 token with valid standard claims. */
export async function hs256Token(
  secret: string,
  claims: Claims = {},
  header: Claims = {},
): Promise<string> {
  const h = segment({ alg: "HS256", typ: "JWT", kid: "key-1", ...header });
  const p = segment({ ...standardClaims(), ...claims });
  return `${h}.${p}.${await hmac(secret, `${h}.${p}`)}`;
}

export async function makeRing(): Promise<KeyRing> {
  const keys = [await rsaKey("key-1"), await rsaKey("key-2")];
  const byKid = (kid: string): RsaTestKey => {
    const key = keys.find((k) => k.kid === kid);
    if (key === undefined) throw new Error("no test key " + kid);
    return key;
  };
  return {
    keys,
    jwks: (of = keys) => ({ keys: of.map((k) => ({ ...k.jwk })) }),
    keySource: (extra = []) =>
      staticKeySource({
        keys: [...keys.map((k) => ({ ...k.jwk })), ...extra],
      }),
    token: (claims = {}, header = {}, kid = keys[0]!.kid) =>
      signedToken(byKid(kid), claims, { kid, ...header }),
  };
}

/** A token signed by `key`; its header names key.kid unless overridden. */
export async function signedToken(
  key: RsaTestKey,
  claims: Claims = {},
  header: Claims = {},
): Promise<string> {
  const h = segment({ alg: "RS256", typ: "JWT", kid: key.kid, ...header });
  const p = segment({ ...standardClaims(), ...claims });
  const signature = await key.sign(ascii(`${h}.${p}`));
  return `${h}.${p}.${b64url(signature)}`;
}

let shared: Promise<KeyRing> | null = null;
/** This test file's ring (Vitest keeps module state per file). */
export function accessKeys(): Promise<KeyRing> {
  shared ??= makeRing();
  return shared;
}

/** The config the Worker entry reads for the fake bindings. */
export function accessConfig(): {
  issuer: string;
  audience: string;
  certsUrl: string;
} {
  return { issuer: ISSUER, audience: AUDIENCE, certsUrl: CERTS_URL };
}

/**
 * A valid token whose total length is the smallest this ring can sign that is
 * at least `size` (a padding claim absorbs the difference). Unpadded base64
 * skips one length in four, so one size in four is not signable for a given
 * header; `header` can change the header's length to reach such a size.
 */
export async function tokenAtLeast(
  ring: KeyRing,
  size: number,
  header: Claims = {},
): Promise<string> {
  let low = 0;
  let high = size;
  while (low < high) {
    const mid = (low + high) >> 1;
    const token = await ring.token({ pad: "x".repeat(mid) }, header);
    if (token.length >= size) high = mid;
    else low = mid + 1;
  }
  return ring.token({ pad: "x".repeat(low) }, header);
}

/**
 * A valid token of the largest length this ring can sign that is at most
 * `size`. See tokenAtLeast for why one size in four is not signable.
 */
export async function tokenAtMost(
  ring: KeyRing,
  size: number,
  header: Claims = {},
): Promise<string> {
  let low = 0;
  let high = size;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    const token = await ring.token({ pad: "x".repeat(mid) }, header);
    if (token.length <= size) low = mid;
    else high = mid - 1;
  }
  return ring.token({ pad: "x".repeat(low) }, header);
}
