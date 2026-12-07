import type { AccessConfig } from "./access-config";
import type { KeySource } from "./jwks";

export type AccessJwtResult =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly reason: string };

/**
 * Verifies one Cloudflare Access JWT. The reason is a fixed internal string
 * for the log; it never reaches a client.
 */
export async function verifyAccessJwt(
  token: unknown,
  cfg: AccessConfig,
  keys: KeySource,
  now: number,
): Promise<AccessJwtResult> {
  // RED (07-5): fail-closed stub. Every token is refused until the verifier is
  // built; test/auth/access-jwt.test.ts is its specification.
  void [cfg, keys, now];
  return { ok: false, reason: "not_built" };
}
