import type { Context } from "hono";

import type { ErrorCode } from "@guia-la/contracts";

import type { ApiEnv } from "./app";
import { errorResponse } from "./middleware/error";

export interface MetaOptions {
  destination?: string | null;
  locale?: string;
  fallback?: boolean;
  source?: string;
  validUntil?: string | null;
  /** The instant the answer was computed at; defaults to the clock now. */
  generatedAt?: Date;
  /** The success status: 201 for a create, 200 for everything else. */
  status?: 200 | 201;
  /**
   * A paged answer only: the cursor of the page that follows, or null on the
   * last one. It sits on the envelope beside data and meta; an unpaged answer
   * has no next_cursor key.
   */
  nextCursor?: string | null;
}

/** Success envelope: { data, meta }. meta.cache is the class the route really sends. */
export function ok<T>(c: Context<ApiEnv>, data: T, opts: MetaOptions = {}) {
  return c.json(
    {
      data,
      meta: {
        destination: opts.destination ?? null,
        locale: opts.locale ?? "en",
        fallback: opts.fallback ?? false,
        generated_at: (opts.generatedAt ?? c.get("now")()).toISOString(),
        source: opts.source ?? "api",
        valid_until: opts.validUntil ?? null,
        cache: c.get("cacheClass") ?? "no-store",
      },
      ...(opts.nextCursor === undefined
        ? {}
        : { next_cursor: opts.nextCursor }),
    },
    opts.status ?? 200,
  );
}

/** Error envelope with this request's id (non-2xx is no-store via cache()). */
export const fail = (c: Context<ApiEnv>, status: number, code: ErrorCode) =>
  errorResponse(status, code, c.get("requestId"));
