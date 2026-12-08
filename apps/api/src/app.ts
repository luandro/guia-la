import type { CacheClass } from "@guia-la/contracts";
import type { RepositoryContext } from "@guia-la/db";

import { ApiHono } from "./hono";
import { injectedBuildInfo, parseBuildInfo } from "./build-info";
import { routeKey, UNMETERED_ROUTES } from "./cost-route";
import { defaultNoStore } from "./middleware/cache";
import { installErrorHandlers, normalizeThrown } from "./middleware/error";
import { requestId } from "./middleware/request-id";
import { adminRoutes } from "./routes/v1/admin/whoami";
import { destinationRoutes } from "./routes/v1/destinations";
import { metaRoutes } from "./routes/v1/meta";
import { boatRoutes } from "./routes/v1/boats";
import { placeRoutes } from "./routes/v1/places";
import { tideRoutes } from "./routes/v1/tides";
import type { AuthOptions } from "./middleware/auth";

/** Hono env: per-request variables only. Bindings stay in the Worker entry. */
export interface ApiEnv {
  Variables: {
    requestId: string;
    cacheClass: CacheClass;
    now: () => Date;
    /** Set when createApp got a repository; read only through context.repoOf. */
    repo: RepositoryContext;
    /**
     * Seconds of freshness left in the response (set by a route whose answer
     * expires). The cache middleware never sends a larger max-age.
     */
    maxAgeCap?: number;
  };
}

export interface AppOptions {
  /** Untrusted build info (defaults to the bundler-injected value). */
  buildInfo?: unknown;
  now?: () => Date;
  /** Built by the Worker entry from the binding; the app never sees env. */
  repo?: RepositoryContext;
  /**
   * Cloudflare Access configuration and key source (07-5). Absent means every
   * /v1/admin route answers 401: public routes are not affected.
   */
  auth?: AuthOptions;
}

export function createApp(opts: AppOptions = {}) {
  const app = new ApiHono();
  const now = opts.now ?? (() => new Date());
  app.use("*", requestId());
  app.use("*", normalizeThrown());
  app.use("*", defaultNoStore());
  app.use("*", async (c, next) => {
    c.set("now", now);
    if (opts.repo === undefined) return next();
    const repo = opts.repo;
    // One meter per request: the context is shared between requests in
    // tests, the meter is not. Only this request's handles carry it.
    const meter = repo.startMeter();
    c.set("repo", {
      ...repo,
      forDestination: (id) => repo.forDestination(id, meter),
    });
    try {
      await next();
    } finally {
      // The report is a side effect: a failure to record it never changes
      // the response the request already produced.
      try {
        const route = routeKey(c);
        if (!UNMETERED_ROUTES.has(route)) {
          repo.flushMeter(meter, route, now());
        }
      } catch {
        console.error("cost meter flush failed", {
          category: "cost_meter",
          requestId: c.get("requestId"),
        });
      }
    }
  });
  app.route(
    "/v1/meta",
    metaRoutes(parseBuildInfo(opts.buildInfo ?? injectedBuildInfo())),
  );
  app.route("/v1/destinations", destinationRoutes());
  app.route("/v1/destinations/:slug/places", placeRoutes());
  app.route("/v1/destinations/:slug/boats", boatRoutes());
  app.route("/v1/destinations/:slug/tides", tideRoutes());
  app.route("/v1/admin", adminRoutes(opts.auth));
  installErrorHandlers(app);
  return app;
}
