/**
 * Verification keys for Cloudflare Access tokens (07-5).
 *
 * - `createJwksKeySource`: the team's certs endpoint, with a bounded fetch and
 *   a module-level cache per certs URL.
 * - `staticKeySource`: a JWKS held in memory (tests, no network).
 */
export interface KeySource {
  /** The verification key for this kid, or null when the keyset has none. */
  getKey(kid: string): Promise<CryptoKey | null>;
}

/** No verification key is available at all. The caller answers 401. */
export class KeysUnavailable extends Error {
  constructor() {
    super("no verification keys available");
    this.name = "KeysUnavailable";
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface JwksOptions {
  certsUrl: string;
  fetch: FetchLike;
  /** The clock, in epoch milliseconds. */
  now: () => number;
  /** A fetched keyset is fresh for this long. Default 5 minutes. */
  ttlMs?: number;
  /** At most one fetch per window, whatever asks for it. Default 30 seconds. */
  cooldownMs?: number;
}

// Fail closed: no kid is known. (Used by the RED stubs below.)
const noKeys = (): KeySource => ({ getKey: () => Promise.resolve(null) });

// RED (07-5): fail-closed stubs. No key is ever available until the key
// sources are built; test/auth/jwks.test.ts is their specification.
export function createJwksKeySource(opts: JwksOptions): KeySource {
  void opts;
  return noKeys();
}

export function staticKeySource(jwks: unknown): KeySource {
  void jwks;
  return noKeys();
}

/** Test-only: forgets every cached keyset. */
export function resetJwksCache(): void {}
