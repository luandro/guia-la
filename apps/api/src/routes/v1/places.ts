import {
  placeListQuerySchema,
  placeParamsSchema,
  placeQuerySchema,
} from "@guia-la/contracts";
import type { PlaceData } from "@guia-la/contracts";
import type { Locale } from "@guia-la/core";
import type { Context } from "hono";
import { Hono } from "hono";
import type { z } from "zod";

import type { ApiEnv } from "../../app";
import { scopeOf } from "../../context";
import type { Scope } from "../../context";
import { fail, ok } from "../../envelope";
import { localize } from "../../locale";
import { cache } from "../../middleware/cache";
import { queryObject } from "../../query";

type PlaceRow = Awaited<ReturnType<Scope["repo"]["places"]["bySlug"]>> & object;

/** A published place with default-locale text, or null (never served). */
function present(
  row: PlaceRow,
  locale: Locale,
  defaultLocale: Locale,
): PlaceData | null {
  if (row.status !== "published") return null;
  const name = localize(row.content, "name", locale, defaultLocale);
  const summary = localize(row.content, "summary", locale, defaultLocale);
  if (!name || !summary) return null;
  return {
    id: row.id,
    slug: row.slug,
    categoryId: row.categoryId,
    location: { lat: row.lat, lng: row.lng },
    name,
    summary,
    source: row.source,
    sourceUrl: row.sourceUrl,
    checkedAt: row.checkedAt.toISOString(),
    license: row.license,
  };
}

/** 400 unsupported_locale unless the destination supports the locale. */
const unsupported = (scope: Scope, locale: Locale) =>
  !scope.destination.locales.includes(locale);

/** The query failed its schema: a bad locale is its own code. */
function queryError(c: Context<ApiEnv>, error: z.ZodError) {
  const code = error.issues.some((i) => i.path[0] === "locale")
    ? "unsupported_locale"
    : "bad_request";
  return fail(c, 400, code);
}

const anyFallback = (p: PlaceData) => p.name.fallback || p.summary.fallback;

export function placeRoutes() {
  const r = new Hono<ApiEnv>();

  r.get("/", cache("public-short"), async (c) => {
    const params = placeParamsSchema
      .pick({ slug: true })
      .safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = placeListQuerySchema.safeParse(queryObject(c));
    if (!query.success) return queryError(c, query.error);
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const def = scope.destination.defaultLocale;
    const locale = query.data.locale ?? def;
    if (unsupported(scope, locale)) return fail(c, 400, "unsupported_locale");
    const rows = await scope.repo.places.list({
      status: "published",
      limit: query.data.limit ?? 50,
      categoryId: query.data.category,
    });
    const places = rows.flatMap((row) => present(row, locale, def) ?? []);
    return ok(c, places, {
      destination: scope.destination.slug,
      locale,
      fallback: places.some(anyFallback),
      source: "d1",
    });
  });

  r.get("/:placeSlug", cache("public-short"), async (c) => {
    const params = placeParamsSchema.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = placeQuerySchema.safeParse(queryObject(c));
    if (!query.success) return queryError(c, query.error);
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const def = scope.destination.defaultLocale;
    const locale = query.data.locale ?? def;
    if (unsupported(scope, locale)) return fail(c, 400, "unsupported_locale");
    const row = await scope.repo.places.bySlug(params.data.placeSlug);
    const place = row === null ? null : present(row, locale, def);
    if (place === null) return fail(c, 404, "not_found");
    return ok(c, place, {
      destination: scope.destination.slug,
      locale,
      fallback: anyFallback(place),
      source: "d1",
    });
  });

  return r;
}
