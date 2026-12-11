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

const ISSUER = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/;
const AUDIENCE = /^[A-Za-z0-9]{16,128}$/;

/** The configuration, frozen, or null when a binding is missing or malformed. Never throws. */
export function readAccessConfig(
  bindings: AccessEnv | undefined,
): AccessConfig | null {
  if (bindings === null || typeof bindings !== "object") return null;
  const issuer = bindings.ACCESS_TEAM_DOMAIN;
  const audience = bindings.ACCESS_AUD;
  if (typeof issuer !== "string" || !ISSUER.test(issuer)) return null;
  if (typeof audience !== "string" || !AUDIENCE.test(audience)) return null;
  return Object.freeze({
    issuer,
    audience,
    certsUrl: issuer + "/cdn-cgi/access/certs",
  });
}
