/**
 * Cloudflare Access configuration (07-5), read by the Worker entry from two
 * bindings. Both are required; anything missing or malformed reads as null and
 * every /v1/admin route then fails closed (401).
 *
 * - ACCESS_TEAM_DOMAIN: the team's full origin, exactly as it appears in the
 *   token's `iss`, e.g. `https://<team>.cloudflareaccess.com` (lowercase, no
 *   trailing slash). The issuer is taken whole rather than built from a team
 *   name: nothing is assembled here, and one regex validates the value every
 *   token is compared with.
 * - ACCESS_AUD: the Access application's audience tag (the token's `aud`).
 */
export interface AccessConfig {
  readonly issuer: string;
  readonly audience: string;
  readonly certsUrl: string;
}

/** The two bindings this reader looks at; no other binding is ever read. */
export interface AccessEnv {
  ACCESS_TEAM_DOMAIN?: unknown;
  ACCESS_AUD?: unknown;
}

// RED (07-5): fail-closed stub. Every binding set reads as missing until the
// reader is built; test/auth/access-config.test.ts is its specification.
export function readAccessConfig(
  bindings: AccessEnv | undefined,
): AccessConfig | null {
  void bindings;
  return null;
}
