// TEST-ONLY: request helpers for the /v1/admin route tests (07-5). The two
// body constants are the complete envelopes: everything a client can learn
// from a refusal or a denial, request id aside.
import { accessKeys, segment } from "./keys.test-helper";
import type { Claims } from "./keys.test-helper";

/** The only credential an admin route reads. */
export const TOKEN = "cf-access-jwt-assertion";
export const WHOAMI = "/v1/admin/destinations/cotijuba/whoami";
export const SERRA_WHOAMI = "/v1/admin/destinations/serra/whoami";
/** The one 401 body every refusal sends, request id aside. */
export const UNAUTHORIZED =
  '{"error":{"code":"unauthorized","reason":"unauthorized","message":"Authentication is required.","requestId":"<id>"}}';
/** The one 403 body every denial sends, request id aside. */
export const FORBIDDEN =
  '{"error":{"code":"forbidden","reason":"forbidden","message":"Access is denied.","requestId":"<id>"}}';

export type Init = Record<string, string>;

/** Request headers carrying `token`, plus any extras. */
export async function bearing(
  token: string | Promise<string>,
  extra: Init = {},
): Promise<Init> {
  return { [TOKEN]: await token, ...extra };
}

/**
 * A token signed by the test ring for `email`, with `claims` merged over the
 * valid standard claims (a claim set to undefined is left out) and an
 * optional header override and signing key.
 */
export async function tokenFor(
  email: string,
  claims: Claims = {},
  header: Claims = {},
  kid?: string,
): Promise<string> {
  const ring = await accessKeys();
  return ring.token({ email, ...claims }, header, kid);
}

/**
 * A token valid against the real clock, for the Worker entry: its clock is
 * Date.now, not the injected FIXED_NOW the rest of the tests freeze.
 */
export async function tokenNow(email: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return tokenFor(email, { iat: now - 60, nbf: now - 60, exp: now + 3600 });
}

/** A body with its request id replaced, and the other response headers. */
export async function fingerprint(res: Response) {
  const text = await res.text();
  const id = res.headers.get("x-request-id") ?? "";
  const headers = [...res.headers]
    .filter(([name]) => name !== "x-request-id")
    .map(([name, value]) => `${name}: ${value}`)
    .sort();
  return { body: text.replaceAll(id, "<id>"), headers: headers.join(" | ") };
}

/** The structured entries a console spy got, for one log category. */
export function byCategory(
  calls: unknown[][],
  category: string,
): Record<string, unknown>[] {
  return calls
    .map((call) => call[1] as Record<string, unknown> | undefined)
    .filter(
      (entry): entry is Record<string, unknown> => entry?.category === category,
    );
}

/** The token with its payload edited under the old signature. */
export async function tamper(
  token: string | Promise<string>,
  edit: (claims: Record<string, unknown>) => void,
): Promise<string> {
  const [h, p, s] = (await token).split(".");
  const claims = JSON.parse(
    Buffer.from(p!, "base64url").toString("utf8"),
  ) as Record<string, unknown>;
  edit(claims);
  return `${h}.${segment(claims)}.${s}`;
}

/** The token with one character of its signature changed. */
export function tamperSignature(token: string): string {
  const [h, p, s] = token.split(".");
  const flipped = s!.slice(0, -2) + (s!.at(-2) === "A" ? "B" : "A") + s!.at(-1);
  return `${h}.${p}.${flipped}`;
}
