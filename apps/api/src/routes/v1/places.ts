import { OPERATIONS, placeDataSchema } from "@guia-la/contracts";
import type { PlaceData } from "@guia-la/contracts";
import {
  parseStoredPlaceDetails,
  resolveNote,
  type Locale,
} from "@guia-la/core";
import type { Context } from "hono";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { scopeOf } from "../../context";
import type { Scope } from "../../context";
import { fail, ok } from "../../envelope";
import { hasDefaultEntry, localize, negotiateLocale } from "../../locale";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";

type PlaceRow = NonNullable<
  Awaited<ReturnType<Scope["repo"]["places"]["bySlug"]>>
>;

/**
 * A row becomes a response item only if it is published, has a valid
 * default-locale entry (before any translation is served) and the built item
 * passes the response contract. Otherwise null; a contract failure is logged
 * with a fixed category and no values.
 */
function present(
  row: PlaceRow,
  locale: Locale,
  defaultLocale: Locale,
  includeDetails: boolean,
): PlaceData | null {
  if (row.status !== "published") return null;
  if (!hasDefaultEntry(row.content, defaultLocale)) return null;
  const name = localize(row.content, "name", locale, defaultLocale);
  const summary = localize(row.content, "summary", locale, defaultLocale);
  if (!name || !summary) return null;
  // D1 allows positive integers beyond the Date range; toISOString would throw.
  if (Number.isNaN(row.checkedAt.getTime())) {
    console.error("response row dropped", {
      category: "contract_violation",
      kind: "place",
    });
    return null;
  }
  let details: {
    offers?: string[];
    how_to_get_there?: {
      value: string;
      locale: Locale;
      fallback: boolean;
      machineTranslated: boolean;
    };
    tips?: {
      value: string;
      locale: Locale;
      fallback: boolean;
      machineTranslated: boolean;
    };
  } = {};
  if (includeDetails && row.details !== null && row.details !== undefined) {
    const { details: storedDetails, stripped } = parseStoredPlaceDetails(
      row.details,
    );
    if (stripped) {
      console.error("place details sanitized", {
        category: "contract_violation",
        kind: "place_details",
      });
    }
    const howTo = resolveNote(
      storedDetails.howToGetThere,
      locale,
      defaultLocale,
    );
    const tips = resolveNote(storedDetails.tips, locale, defaultLocale);
    details = {
      ...(storedDetails.offers && storedDetails.offers.length > 0
        ? { offers: storedDetails.offers }
        : {}),
      ...(howTo
        ? {
            how_to_get_there: {
              value: howTo.text,
              locale: howTo.locale,
              fallback: howTo.isFallback,
              machineTranslated: false,
            },
          }
        : {}),
      ...(tips
        ? {
            tips: {
              value: tips.text,
              locale: tips.locale,
              fallback: tips.isFallback,
              machineTranslated: false,
            },
          }
        : {}),
    };
  }
  const item = {
    id: row.id,
    slug: row.slug,
    category_id: row.categoryId,
    location: { lat: row.lat, lng: row.lng },
    name,
    summary,
    ...details,
    source: row.source,
    source_url: row.sourceUrl,
    checked_at: row.checkedAt.toISOString(),
    license: row.license,
  };
  const parsed = placeDataSchema.safeParse(item);
  if (!parsed.success) {
    console.error("response row dropped", {
      category: "contract_violation",
      kind: "place",
    });
    return null;
  }
  return parsed.data;
}

type Resolved = { locale: Locale } | { error: Response };

/**
 * ?locale= wins and must be one of the destination's locales (else 400
 * unsupported_locale); without it, Accept-Language picks the first supported
 * tag, else the destination default. A bad header is never an error.
 */
function resolveLocale(
  c: Context<ApiEnv>,
  scope: Scope,
  requested: string | undefined,
): Resolved {
  const supported = scope.destination.locales;
  if (requested !== undefined) {
    const locale = supported.find((l) => l === requested);
    return locale ? { locale } : { error: fail(c, 400, "unsupported_locale") };
  }
  return {
    locale:
      negotiateLocale(c.req.header("accept-language"), supported) ??
      scope.destination.defaultLocale,
  };
}

const anyFallback = (p: PlaceData) =>
  p.name.fallback ||
  p.summary.fallback ||
  Boolean(p.how_to_get_there?.fallback) ||
  Boolean(p.tips?.fallback);

/**
 * Eligibility is applied before the limit. Rows are read in pages of the
 * largest size, at most MAX_PAGES of them, so the scan bound does not shrink
 * with a small ?limit=.
 */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

export function placeRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("public-short", { varyAcceptLanguage: true });

  r.get("/", route, async (c) => {
    const params = OPERATIONS.listPlaces.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.listPlaces.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const resolved = resolveLocale(c, scope, query.data.locale);
    if ("error" in resolved) return resolved.error;
    const { locale } = resolved;
    const def = scope.destination.defaultLocale;
    const limit = query.data.limit ?? 50;
    // Rows that cannot be served (no default-locale text, contract failure)
    // must not displace servable ones, so page on until the limit is filled
    // or the rows run out; bounded by MAX_PAGES.
    const places: PlaceData[] = [];
    for (let page = 0; page < MAX_PAGES && places.length < limit; page++) {
      const rows = await scope.repo.places.list({
        status: "published",
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        categoryId: query.data.category,
      });
      for (const row of rows) {
        const item = present(row, locale, def, query.data.details === "1");
        if (item !== null && places.length < limit) places.push(item);
      }
      if (rows.length < PAGE_SIZE) break;
    }
    return ok(c, places, {
      destination: scope.destination.slug,
      locale,
      fallback: places.some(anyFallback),
      source: "d1",
    });
  });

  r.get("/:placeSlug", route, async (c) => {
    const params = OPERATIONS.getPlace.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.getPlace.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const resolved = resolveLocale(c, scope, query.data.locale);
    if ("error" in resolved) return resolved.error;
    const { locale } = resolved;
    const row = await scope.repo.places.bySlug(params.data.placeSlug);
    const place =
      row === null
        ? null
        : present(
            row,
            locale,
            scope.destination.defaultLocale,
            query.data.details === "1",
          );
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
