/**
 * tools/i18n-check is a plain .mjs script with no build step and no published
 * types. The regression trap runs the real check, so declare only the surface
 * it uses instead of copying the implementation.
 */
declare module "*/i18n-check.mjs" {
  export function compareCatalogs(
    reference: Record<string, unknown>,
    candidates: Record<string, Record<string, unknown>>,
  ): string[];

  export function flattenKeys(catalog: Record<string, unknown>): Set<string>;

  export function flattenEntries(
    catalog: Record<string, unknown>,
    prefix?: string,
    out?: Map<string, unknown>,
  ): Map<string, unknown>;

  export function placeholders(value: unknown): Set<string>;
}
