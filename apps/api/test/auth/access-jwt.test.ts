import { beforeEach, describe, expect, it } from "vitest";

import { verifyAccessJwt } from "../../src/auth/access-jwt";
import { KeysUnavailable, staticKeySource } from "../../src/auth/jwks";
import type { KeySource } from "../../src/auth/jwks";
import {
  AUDIENCE,
  CERTS_URL,
  ISSUER,
  NOW_MS,
  NOW_S,
  accessKeys,
  ascii,
  b64url,
  ecJwk,
  hs256Token,
  rsaKey,
  segment,
  signedToken,
  spkiPem,
  standardClaims,
  tokenAtLeast,
  tokenAtMost,
} from "./keys.test-helper";
import type { Claims, KeyRing, RsaTestKey } from "./keys.test-helper";

const config = { issuer: ISSUER, audience: AUDIENCE, certsUrl: CERTS_URL };
/**
 * Every reason the verifier can give: the closed vocabulary of the auth log.
 * A reason is internal; a client only ever learns "401".
 */
const REASONS = [
  "oversize",
  "malformed",
  "header",
  "alg",
  "kid",
  "typ",
  "crit",
  "unknown_kid",
  "signature",
  "payload",
  "iss",
  "aud",
  "exp",
  "expired",
  "nbf",
  "email",
];

/** Three segments with the RS256 signature of `h.p`. */
async function assemble(key: RsaTestKey, h: string, p: string) {
  const signature = await key.sign(ascii(`${h}.${p}`));
  return `${h}.${p}.${b64url(signature)}`;
}

/** A compact serialization with an empty signature, as alg none invites. */
const unsignedToken = (header: Claims) =>
  `${segment(header)}.${segment(standardClaims())}.`;

interface Tools {
  ring: KeyRing;
  first: RsaTestKey;
  second: RsaTestKey;
  keys: KeySource;
  /** The first public key as PEM: the text an algorithm-confusion attack uses. */
  pem: string;
  /** A valid token with `claims` merged in, signed by `key` (default first). */
  token(claims?: Claims, header?: Claims, key?: RsaTestKey): Promise<string>;
  /** A valid token whose payload was replaced under the old signature. */
  tampered(claims: Claims): Promise<string>;
  /** A token whose payload is the raw text (any bytes), signed by `key`. */
  raw(text: string, header?: Claims, key?: RsaTestKey): Promise<string>;
  /** The header and payload of one token, the signature of another of the same key. */
  crossSigned(): Promise<string>;
}

let t: Tools;
beforeEach(async () => {
  const ring = await accessKeys();
  const first = ring.keys[0]!;
  const second = ring.keys[1]!;
  const headerOf = (key: RsaTestKey, header: Claims = {}) => ({
    alg: "RS256",
    typ: "JWT",
    kid: key.kid,
    ...header,
  });
  const raw = (text: string, header: Claims = {}, key = first) =>
    assemble(key, segment(headerOf(key, header)), b64url(ascii(text)));
  t = {
    ring,
    first,
    second,
    keys: ring.keySource(),
    pem: await spkiPem(first),
    token: (claims = {}, header = {}, key = first) =>
      signedToken(key, { ...standardClaims(), ...claims }, header),
    tampered: async (claims) => {
      const [h, , s] = (await signedToken(first)).split(".");
      return `${h}.${segment({ ...standardClaims(), ...claims })}.${s}`;
    },
    raw,
    crossSigned: async () => {
      const [h, p] = (await signedToken(first)).split(".");
      const [, , s] = (
        await signedToken(first, { ...standardClaims(), email: "x@y.zz" })
      ).split(".");
      return `${h}.${p}.${s}`;
    },
  };
});

const verify = (token: unknown, now = NOW_MS, keys: KeySource = t.keys) =>
  verifyAccessJwt(token, config, keys, now);

/** The fixed reason `token` was refused (and it must be refused). */
async function refusal(
  token: unknown,
  now = NOW_MS,
  keys?: KeySource,
): Promise<string> {
  const result = await verify(token, now, keys);
  expect(result.ok, "accepted " + String(token).slice(0, 48)).toBe(false);
  if (result.ok) return "accepted";
  expect(REASONS, result.reason).toContain(result.reason);
  return result.reason;
}

type Attack = [name: string, make: () => unknown | Promise<unknown>];

/** The valid token, one part changed by hand. */
async function changed(
  edit: (parts: [string, string, string]) => string,
): Promise<string> {
  const token = await t.token();
  const parts = token.split(".") as [string, string, string];
  return edit(parts);
}

/** The valid token as one string, edited by hand. */
async function edited(edit: (token: string) => string): Promise<string> {
  return edit(await t.token());
}

const pad = "x".repeat(80);

/** Not kate@example.org until it is lowercased: U+212A is a `k`. */
const KELVIN_EMAIL = String.fromCodePoint(0x212a) + "ate@example.org";
/** One character longer once lowercased: U+0130 is `i` and U+0307. */
const DOTTED_I_EMAIL = "ka" + String.fromCodePoint(0x130) + "e@example.org";
/** A letter outside ASCII (U+00F6). */
const NON_ASCII_EMAIL = "edit" + String.fromCodePoint(0xf6) + "r@example.org";
/** A U+00A0 at the end: the kind of space `trim` removes. */
const NO_BREAK_SPACE_EMAIL =
  "editor-a@example.org" + String.fromCodePoint(0xa0);

/** Every token the verifier must refuse, by what it models. */
const ATTACKS: Attack[] = [
  ["a tampered payload", () => t.tampered({ email: "attacker@example.org" })],
  ["a tampered audience", () => t.tampered({ aud: "attackeraudience" })],
  ["a tampered issuer", () => t.tampered({ iss: ISSUER + ".evil" })],
  ["a tampered expiry", () => t.tampered({ exp: NOW_S + 999_999 })],
  ["a signature of another token", () => t.crossSigned()],
  [
    "a signature by the other key",
    () => t.token({}, { kid: t.first.kid }, t.second),
  ],
  ["a signature cut short", () => edited((x) => x.slice(0, -4))],
  [
    "a tampered signature",
    () =>
      changed(
        ([h, p, s]) =>
          `${h}.${p}.${s.slice(0, -2)}${s.at(-2) === "A" ? "B" : "A"}${s.at(-1)}`,
      ),
  ],
  [
    "a wrong audience",
    () => t.token({ aud: "someoneelsesaudience0000000000000000000" }),
  ],
  ["a prefix of the audience", () => t.token({ aud: AUDIENCE.slice(0, 63) })],
  ["the audience plus one character", () => t.token({ aud: AUDIENCE + "0" })],
  ["the issuer as audience", () => t.token({ aud: ISSUER })],
  ["an audience array without the tag", () => t.token({ aud: ["a", "b"] })],
  ["the tag inside a longer member", () => t.token({ aud: ["x" + AUDIENCE] })],
  [
    "an object audience naming the tag",
    () => t.token({ aud: { [AUDIENCE]: 1 } }),
  ],
  ["the tag in an array with a number", () => t.token({ aud: [AUDIENCE, 42] })],
  ["the tag in an array with a null", () => t.token({ aud: [AUDIENCE, null] })],
  [
    "the tag in an array with an array",
    () => t.token({ aud: [AUDIENCE, ["x"]] }),
  ],
  ["an empty audience array", () => t.token({ aud: [] })],
  ["no audience", () => t.token({ aud: undefined })],
  ["a null audience", () => t.token({ aud: null })],
  [
    "a wrong issuer",
    () => t.token({ iss: "https://other-team.cloudflareaccess.com" }),
  ],
  ["no issuer", () => t.token({ iss: undefined })],
  ["the issuer with a trailing slash", () => t.token({ iss: ISSUER + "/" })],
  [
    "the issuer in another case",
    () => t.token({ iss: ISSUER.replace("/g", "/G") }),
  ],
  ["expired 61 seconds ago", () => t.token({ exp: NOW_S - 61 })],
  ["expired an hour ago", () => t.token({ exp: NOW_S - 3600 })],
  ["no exp", () => t.token({ exp: undefined })],
  ["a null exp", () => t.token({ exp: null })],
  ["a string exp", () => t.token({ exp: String(NOW_S + 3600) })],
  ["a negative exp", () => t.token({ exp: -1 })],
  [
    "an exp too large for a float",
    () =>
      t.raw(
        JSON.stringify({ ...standardClaims(), exp: 0 }).replace(
          '"exp":0',
          '"exp":1e999',
        ),
      ),
  ],
  ["not valid for another 61 seconds", () => t.token({ nbf: NOW_S + 61 })],
  ["a null nbf", () => t.token({ nbf: null })],
  ["a string nbf", () => t.token({ nbf: String(NOW_S) })],
  ["no email", () => t.token({ email: undefined })],
  ["a number email", () => t.token({ email: 42 })],
  ["a null email", () => t.token({ email: null })],
  ["an array email", () => t.token({ email: ["editor@example.org"] })],
  [
    "an object email",
    () => t.token({ email: { address: "editor@example.org" } }),
  ],
  ["an empty email", () => t.token({ email: "" })],
  ["an email without an @", () => t.token({ email: "editor.example.org" })],
  ["an email that is only an @", () => t.token({ email: "@" })],
  [
    "an email of 255 characters",
    () => t.token({ email: "a".repeat(243) + "@example.org" }),
  ],
  [
    "an email that only folds onto another address: a Kelvin sign for the k",
    () => t.token({ email: KELVIN_EMAIL }),
  ],
  [
    "an email that grows when lowercased: a dotted capital I",
    () => t.token({ email: DOTTED_I_EMAIL }),
  ],
  [
    "an email with a letter outside ASCII",
    () => t.token({ email: NON_ASCII_EMAIL }),
  ],
  [
    "an email with a space inside",
    () => t.token({ email: "editor a@example.org" }),
  ],
  [
    "an email with a no-break space at the end",
    () => t.token({ email: NO_BREAK_SPACE_EMAIL }),
  ],
  [
    "an email with a tab at the end",
    () => t.token({ email: "editor-a@example.org\t" }),
  ],
  [
    "an email with a newline inside",
    () => t.token({ email: "editor-a\n@example.org" }),
  ],
  [
    "an email with a control character",
    () => t.token({ email: "editor-a@example.org\u0007" }),
  ],
  [
    "an email with a delete character",
    () => t.token({ email: "editor-a@example.org\u007f" }),
  ],
  [
    "alg none, unsigned",
    () => unsignedToken({ alg: "none", kid: t.first.kid }),
  ],
  ["alg none with a signature", () => t.token({}, { alg: "none" })],
  ["alg None with a signature", () => t.token({}, { alg: "None" })],
  ["alg RS512", () => t.token({}, { alg: "RS512" })],
  ["alg PS256", () => t.token({}, { alg: "PS256" })],
  ["alg ES256", () => t.token({}, { alg: "ES256" })],
  ["alg rs256 in lower case", () => t.token({}, { alg: "rs256" })],
  ["no alg", () => t.token({}, { alg: undefined })],
  ["a null alg", () => t.token({}, { alg: null })],
  ["alg HS256 keyed with the public key PEM", () => hs256Token(t.pem)],
  [
    "alg HS256 keyed with the JWK JSON",
    () => hs256Token(JSON.stringify(t.first.jwk)),
  ],
  [
    "alg HS256 keyed with the modulus",
    () => hs256Token(t.first.jwk.n as string),
  ],
  ["alg HS256 keyed with the audience", () => hs256Token(AUDIENCE)],
  ["alg HS256 keyed with the issuer", () => hs256Token(ISSUER)],
  ["no kid", () => t.token({}, { kid: undefined })],
  ["an empty kid", () => t.token({}, { kid: "" })],
  ["a null kid", () => t.token({}, { kid: null })],
  ["a numeric kid", () => t.token({}, { kid: 1 })],
  ["a kid of 129 characters", () => t.token({}, { kid: "k".repeat(129) })],
  ["an unknown kid", () => t.token({}, { kid: "key-9" })],
  [
    "another key's kid, signed by the first",
    () => t.token({}, { kid: t.second.kid }),
  ],
  ["a typ other than JWT", () => t.token({}, { typ: "JWS" })],
  ["a null typ", () => t.token({}, { typ: null })],
  ["a crit header", () => t.token({}, { crit: ["exp"] })],
  [
    "a header that is not JSON",
    () =>
      assemble(t.first, b64url(ascii("not json")), segment(standardClaims())),
  ],
  [
    "a header that is an array",
    () =>
      assemble(
        t.first,
        segment([{ alg: "RS256", kid: t.first.kid }]),
        segment(standardClaims()),
      ),
  ],
  [
    "a header that is null",
    () => assemble(t.first, segment(null), segment(standardClaims())),
  ],
  ["a header with no alg", () => t.raw("{}", { alg: undefined })],
  ["a payload that is not JSON, rightly signed", () => t.raw("not json")],
  ["a payload that is an array, rightly signed", () => t.raw("[1,2,3]")],
  ["a payload that is null, rightly signed", () => t.raw("null")],
  [
    "a payload that is a string, rightly signed",
    () => t.raw('"editor@example.org"'),
  ],
  ["two segments", () => changed(([h, p]) => `${h}.${p}`)],
  ["four segments", () => changed(([h, p, s]) => `${h}.${p}.${s}.extra`)],
  ["an empty token", () => ""],
  ["a dot", () => "."],
  ["three dots", () => "..."],
  ["an empty header", () => changed(([, p, s]) => `.${p}.${s}`)],
  ["an empty payload", () => changed(([h, , s]) => `${h}..${s}`)],
  ["an empty signature", () => changed(([h, p]) => `${h}.${p}.`)],
  ["padding at the end", () => changed(([h, p, s]) => `${h}.${p}.${s}=`)],
  ["padding in the header", () => changed(([, p, s]) => `=${pad}.${p}.${s}`)],
  [
    "a segment of length 1 mod 4",
    // Enough characters to leave the header segment one over a multiple of 4.
    () =>
      changed(([h, p, s]) => `${h}${"A".repeat(5 - (h.length % 4))}.${p}.${s}`),
  ],
  [
    "a non-canonical segment",
    () => changed(([h, p, s]) => `${h}.${p.slice(0, -2)}B.${s}`),
  ],
  ["a whitespace prefix", () => edited((x) => " " + x)],
  ["a newline suffix", () => edited((x) => x + "\n")],
  ["a non-ASCII character", () => edited((x) => x + "é")],
  [
    "a token of 8193 bytes, one over the limit",
    () => tokenAtLeast(t.ring, 8193, { typ: undefined }),
  ],
  ["a token far over the limit", () => tokenAtLeast(t.ring, 20_000)],
  ["a number", () => 42],
  ["null", () => null],
  ["undefined", () => undefined],
  ["an array", () => ["a", "b"]],
  ["an object", () => ({ token: "a.b.c" })],
  [
    "a Headers object",
    () => new Headers({ "cf-access-jwt-assertion": "a.b.c" }),
  ],
];

/** Which check refuses an attack: the reason the auth log carries. */
const NAMED: [name: string, reason: string][] = [
  ["a token of 8193 bytes, one over the limit", "oversize"],
  ["a number", "malformed"],
  ["two segments", "malformed"],
  ["an empty header", "malformed"],
  ["padding at the end", "malformed"],
  ["a non-canonical segment", "malformed"],
  ["a segment of length 1 mod 4", "malformed"],
  ["a header that is not JSON", "header"],
  ["a header that is an array", "header"],
  ["a header that is null", "header"],
  ["no alg", "alg"],
  // An unsigned token (alg none) has no third segment to speak of: it fails
  // the structure check before its header is read.
  ["alg none, unsigned", "malformed"],
  ["alg none with a signature", "alg"],
  ["alg HS256 keyed with the public key PEM", "alg"],
  ["no kid", "kid"],
  ["a kid of 129 characters", "kid"],
  ["a typ other than JWT", "typ"],
  ["a crit header", "crit"],
  ["an unknown kid", "unknown_kid"],
  ["a tampered payload", "signature"],
  ["another key's kid, signed by the first", "signature"],
  ["a signature of another token", "signature"],
  ["a payload that is not JSON, rightly signed", "payload"],
  ["a payload that is an array, rightly signed", "payload"],
  ["a wrong issuer", "iss"],
  ["a wrong audience", "aud"],
  ["the tag in an array with a number", "aud"],
  ["the tag in an array with an array", "aud"],
  ["no exp", "exp"],
  ["a string exp", "exp"],
  ["an exp too large for a float", "exp"],
  ["expired an hour ago", "expired"],
  ["not valid for another 61 seconds", "nbf"],
  ["a null nbf", "nbf"],
  ["no email", "email"],
  ["a number email", "email"],
  [
    "an email that only folds onto another address: a Kelvin sign for the k",
    "email",
  ],
  ["an email that grows when lowercased: a dotted capital I", "email"],
  ["an email with a letter outside ASCII", "email"],
  ["an email with a no-break space at the end", "email"],
];

describe("verifyAccessJwt", () => {
  it("accepts a token signed by a key of the set and returns the email", async () => {
    expect(await verify(await t.token())).toEqual({
      ok: true,
      email: "editor@example.org",
    });
    expect(await verify(await t.token({}, {}, t.second))).toEqual({
      ok: true,
      email: "editor@example.org",
    });
  });

  it("takes the email and nothing else from the payload", async () => {
    const token = await t.token({
      sub: "subject-9",
      country: "br",
      destination: "serra",
      roles: ["admin"],
    });
    const result = await verify(token);
    expect(result).toEqual({ ok: true, email: "editor@example.org" });
    expect(Object.keys(result).sort()).toEqual(["email", "ok"]);
  });

  it("lowercases the email, which is how editor_roles stores it", async () => {
    expect(
      await verify(await t.token({ email: "Editor@Example.ORG" })),
    ).toEqual({
      ok: true,
      email: "editor@example.org",
    });
  });

  it("needs no iat, nbf or sub", async () => {
    const token = await t.token({
      iat: undefined,
      nbf: undefined,
      sub: undefined,
    });
    expect((await verify(token)).ok).toBe(true);
  });

  it("accepts the audience inside an array", async () => {
    const audiences = [
      AUDIENCE,
      [AUDIENCE],
      ["another-audience-tag", AUDIENCE],
      [AUDIENCE, "x"],
    ];
    for (const aud of audiences) {
      expect((await verify(await t.token({ aud }))).ok, String(aud)).toBe(true);
    }
  });

  it("checks exp against the injected clock with 60 seconds of tolerance", async () => {
    const token = await t.token({ exp: NOW_S });
    expect((await verify(token, NOW_MS + 60_000)).ok).toBe(true);
    expect((await verify(token, NOW_MS + 60_001)).ok).toBe(false);
    expect((await verify(token, NOW_MS - 1)).ok).toBe(true);
  });

  it("checks nbf against the injected clock with 60 seconds of tolerance", async () => {
    const token = await t.token({ nbf: NOW_S });
    expect((await verify(token, NOW_MS - 60_000)).ok).toBe(true);
    expect((await verify(token, NOW_MS - 60_001)).ok).toBe(false);
    expect((await verify(token, NOW_MS + 1)).ok).toBe(true);
  });

  it("accepts a token of exactly 8192 bytes", async () => {
    // Unpadded base64 skips one length in four, so the header decides which
    // sizes a token can have. With the ring's five-character kid the largest
    // signable size at or under the limit is 8191; with a six-character kid
    // (the same key under another kid) exactly 8192 is signable.
    const smaller = await tokenAtMost(t.ring, 8192);
    expect(smaller).toHaveLength(8191);
    expect(await verify(smaller)).toEqual({
      ok: true,
      email: "editor@example.org",
    });
    const keys = staticKeySource({
      keys: [...t.ring.jwks().keys, { ...t.first.jwk, kid: "key-1x" }],
    });
    const header = { kid: "key-1x" };
    const token = await tokenAtLeast(t.ring, 8192, header);
    expect(token).toHaveLength(8192);
    expect(await verify(token, NOW_MS, keys)).toEqual({
      ok: true,
      email: "editor@example.org",
    });
    const over = await tokenAtLeast(t.ring, 8193, header);
    expect(over).toHaveLength(8194);
    expect(await refusal(over, NOW_MS, keys)).toBe("oversize");
  });

  it("accepts a kid of exactly 128 characters", async () => {
    const kid = "k".repeat(128);
    const token = await t.token({}, { kid });
    expect(await refusal(token)).toBe("unknown_kid");
    const extended = staticKeySource({
      keys: [...t.ring.jwks().keys, { ...t.first.jwk, kid }],
    });
    expect(await verify(token, NOW_MS, extended)).toEqual({
      ok: true,
      email: "editor@example.org",
    });
  });

  it("accepts an email of exactly 254 characters", async () => {
    const email = "a".repeat(242) + "@example.org";
    expect(email).toHaveLength(254);
    expect(await verify(await t.token({ email }))).toEqual({ ok: true, email });
  });

  it("accepts a 254-character email of any printable ASCII, lowercased and nothing else", async () => {
    // Every printable ASCII character but the @ (the separator) and the
    // uppercase letters (they are lowercased), cycled to the limit.
    const chars: string[] = [];
    for (let code = 0x21; code <= 0x7e; code++) {
      const char = String.fromCharCode(code);
      if (char !== "@" && !/[A-Z]/.test(char)) chars.push(char);
    }
    const email = chars.join("").repeat(10).slice(0, 242) + "@example.org";
    expect(email).toHaveLength(254);
    expect(await verify(await t.token({ email }))).toEqual({ ok: true, email });
  });

  it.each(ATTACKS)("refuses %s", async (_name, make) => {
    expect(await refusal(await make())).not.toBe("accepted");
  });

  it("names the check that refused, for the log only", async () => {
    const byName = new Map(ATTACKS);
    for (const [name, reason] of NAMED) {
      const make = byName.get(name);
      expect(make, `${name} is in the attack table`).toBeTypeOf("function");
      expect(await refusal(await make!()), name).toBe(reason);
    }
  });

  it("refuses with a reason from the fixed vocabulary, each one reachable", async () => {
    const seen = new Set<string>();
    for (const [, make] of ATTACKS) seen.add(await refusal(await make()));
    expect([...seen].sort()).toEqual([...new Set(REASONS)].sort());
  });

  it("verifies the signature before it reads the payload", async () => {
    const h = segment({ alg: "RS256", typ: "JWT", kid: t.first.kid });
    const garbage = b64url(ascii("not json"));
    // The right signature over an unreadable payload: the payload is what fails.
    expect(await refusal(await assemble(t.first, h, garbage))).toBe("payload");
    // The wrong signature over the same payload: the signature is what fails.
    expect(await refusal(await assemble(t.second, h, garbage))).toBe(
      "signature",
    );
  });

  it("looks no key up until the header is acceptable", async () => {
    const lookups: string[] = [];
    const spy: KeySource = {
      getKey: async (kid) => {
        lookups.push(kid);
        return t.keys.getKey(kid);
      },
    };
    const refused = [
      await t.token({}, { alg: "none" }),
      await t.token({}, { kid: undefined }),
      await t.token({}, { kid: "k".repeat(129) }),
      await t.token({}, { crit: [] }),
      unsignedToken({ alg: "none", kid: "key-1" }),
      "a.b.c",
    ];
    for (const token of refused) {
      expect((await verify(token, NOW_MS, spy)).ok).toBe(false);
    }
    expect(lookups).toEqual([]);
    expect((await verify(await t.token(), NOW_MS, spy)).ok).toBe(true);
    expect(lookups).toEqual(["key-1"]);
  });

  it("propagates KeysUnavailable when the keyset cannot be read", async () => {
    const down: KeySource = {
      getKey: () => Promise.reject(new KeysUnavailable()),
    };
    await expect(verify(await t.token(), NOW_MS, down)).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
  });

  it("leaves a key source's own failure to the caller, never a pass", async () => {
    const broken: KeySource = {
      getKey: () => Promise.reject(new TypeError("injected: key store down")),
    };
    await expect(verify(await t.token(), NOW_MS, broken)).rejects.toThrow(
      TypeError,
    );
  });

  it("ignores the EC and 1024-bit keys a document may carry", async () => {
    const ec = await ecJwk("ec-key");
    const small = await rsaKey("small-key", 1024);
    const mixed = staticKeySource({
      keys: [ec, small.jwk, ...t.ring.jwks().keys],
    });
    // Signed by a good key but naming the EC key's kid.
    expect(
      await refusal(await t.token({}, { kid: "ec-key" }), NOW_MS, mixed),
    ).toBe("unknown_kid");
    // Signed by the 1024-bit key itself.
    expect(await refusal(await signedToken(small), NOW_MS, mixed)).toBe(
      "unknown_kid",
    );
    expect((await verify(await t.token(), NOW_MS, mixed)).ok).toBe(true);
    // Alone they are no keyset at all.
    const only = staticKeySource({ keys: [ec, small.jwk] });
    await expect(verify(await t.token(), NOW_MS, only)).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
  });
});
