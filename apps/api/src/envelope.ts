import type { Context } from "hono";

import type { ApiEnv } from "./app";

export interface MetaOptions {
  destination?: string | null;
  locale?: string;
  fallback?: boolean;
  source?: string;
  validUntil?: string | null;
}

/** Success envelope: { data, meta }. meta.cache is the class the route really sends. */
export function ok<T>(c: Context<ApiEnv>, data: T, opts: MetaOptions = {}) {
  return c.json({
    data,
    meta: {
      destination: opts.destination ?? null,
      locale: opts.locale ?? "en",
      fallback: opts.fallback ?? false,
      generated_at: c.get("now")().toISOString(),
      source: opts.source ?? "api",
      valid_until: opts.validUntil ?? null,
      cache: c.get("cacheClass") ?? "no-store",
    },
  });
}
