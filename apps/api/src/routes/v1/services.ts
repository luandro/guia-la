import { OPERATIONS, localServiceDataSchema } from "@guia-la/contracts";
import type { LocalServiceData } from "@guia-la/contracts";
import type { Locale } from "@guia-la/core";
import type { Context } from "hono";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { scopeOf } from "../../context";
import type { Scope } from "../../context";
import { fail, ok } from "../../envelope";
import { hasDefaultEntry, localize, negotiateLocale } from "../../locale";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";

// 08-5: the local services directory. Entries are editorial only (D-13b: no
// self-registration, no visitor accounts). The repository already nulls a
// contact unless the person consented, an editor chose to publish it and the
// service is published (packages/db contacts.ts); this route never reads the
// flags itself and never serves them.

type ServiceRow = NonNullable<
  Awaited<ReturnType<Scope["repo"]["localServices"]["bySlug"]>>
>;

/** The category of a service's linked place, memoized for one request. */
type CategoryOf = (placeId: string) => Promise<string | null>;

function categoryLookup(scope: Scope): CategoryOf {
  const seen = new Map<string, Promise<string | null>>();
  return (placeId) => {
    let found = seen.get(placeId);
    if (found === undefined) {
      found = scope.repo.places
        .byId(placeId)
        .then((place) => place?.categoryId ?? null);
      seen.set(placeId, found);
    }
    return found;
  };
}

function dropped() {
  console.error("response row dropped", {
    category: "contract_violation",
    kind: "local_service",
  });
  return null;
}

/**
 * A row becomes a response item only if it is published, has a valid
 * default-locale entry and the built item passes the response contract.
 * A contract failure is logged with a fixed category and no values.
 */
function present(
  row: ServiceRow,
  categoryId: string | null,
  locale: Locale,
  defaultLocale: Locale,
): LocalServiceData | null {
  if (row.status !== "published") return null;
  if (categoryId === null) return null;
  if (!hasDefaultEntry(row.content, defaultLocale)) return null;
  const name = localize(row.content, "name", locale, defaultLocale);
  const summary = localize(row.content, "summary", locale, defaultLocale);
  if (!name || !summary) return null;
  if (Number.isNaN(row.checkedAt.getTime())) return dropped();
  const contact =
    row.contactPhone === null && row.contactEmail === null
      ? null
      : { phone: row.contactPhone, email: row.contactEmail };
  const parsed = localServiceDataSchema.safeParse({
    id: row.id,
    slug: row.slug,
    category_id: categoryId,
    name,
    summary,
    contact,
    source: row.source,
    source_url: row.sourceUrl,
    checked_at: row.checkedAt.toISOString(),
    license: row.license,
  });
  return parsed.success ? parsed.data : dropped();
}

type Resolved = { locale: Locale } | { error: Response };

/** The same locale rule as the places routes: ?locale= wins, then Accept-Language. */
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

const anyFallback = (s: LocalServiceData) =>
  s.name.fallback || s.summary.fallback;

/** Eligibility is applied before the limit, as in the places list. */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

export function serviceRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("public-short", { varyAcceptLanguage: true });

  r.get("/", route, async (c) => {
    const params = OPERATIONS.listLocalServices.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.listLocalServices.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const resolved = resolveLocale(c, scope, query.data.locale);
    if ("error" in resolved) return resolved.error;
    const { locale } = resolved;
    const def = scope.destination.defaultLocale;
    const limit = query.data.limit ?? 50;
    const categoryOf = categoryLookup(scope);
    const services: LocalServiceData[] = [];
    for (let page = 0; page < MAX_PAGES && services.length < limit; page++) {
      const rows = await scope.repo.localServices.list({
        status: "published",
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      for (const row of rows) {
        if (services.length >= limit) break;
        const categoryId = await categoryOf(row.placeId);
        if (
          query.data.category !== undefined &&
          categoryId !== query.data.category
        ) {
          continue;
        }
        const item = present(row, categoryId, locale, def);
        if (item !== null) services.push(item);
      }
      if (rows.length < PAGE_SIZE) break;
    }
    return ok(c, services, {
      destination: scope.destination.slug,
      locale,
      fallback: services.some(anyFallback),
      source: "d1",
    });
  });

  r.get("/:serviceSlug", route, async (c) => {
    const params = OPERATIONS.getLocalService.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.getLocalService.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const resolved = resolveLocale(c, scope, query.data.locale);
    if ("error" in resolved) return resolved.error;
    const { locale } = resolved;
    const row = await scope.repo.localServices.bySlug(params.data.serviceSlug);
    const service =
      row === null || row.status !== "published"
        ? null
        : present(
            row,
            await categoryLookup(scope)(row.placeId),
            locale,
            scope.destination.defaultLocale,
          );
    if (service === null) return fail(c, 404, "not_found");
    return ok(c, service, {
      destination: scope.destination.slug,
      locale,
      fallback: anyFallback(service),
      source: "d1",
    });
  });

  return r;
}
