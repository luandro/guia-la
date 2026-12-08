import type { CacheClass } from "@guia-la/contracts";
import type { RepositoryContext, RequestMeter } from "@guia-la/db";

import { ApiHono } from "./hono";
import { injectedBuildInfo, parseBuildInfo } from "./build-info";
import { routeKey, UNMATCHED, UNMETERED_ROUTES } from "./cost-route";
import { defaultNoStore } from "./middleware/cache";
import { installErrorHandlers, normalizeThrown } from "./middleware/error";
import { requestId } from "./middleware/request-id";
import type { CfPlan } from "./plan";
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
    /** The Cloudflare plan this deployment runs under (07-14). */
    plan: CfPlan;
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
  /** The Cloudflare plan (default free): sizes the ingest and the limits. */
  plan?: CfPlan;
  /** The RATE_LIMITER binding, when the deployment has one (paid only). */
  rateLimiter?: unknown;
}

export function createApp(opts: AppOptions = {}) {
  const app = new ApiHono();
  const now = opts.now ?? (() => new Date());
  app.use("*", requestId());
  app.use("*", normalizeThrown());
  app.use("*", defaultNoStore());
  app.use("*", async (c, next) => {
    c.set("now", now);
    c.set("plan", opts.plan ?? "free");
    if (opts.repo === undefined) return next();
    const repo = opts.repo;
    // One meter per request: the context is shared between requests in
    // tests, the meter is not. Only this request's handles carry it. A meter
    // that cannot start never blocks the request: the repository is used
    // unmetered instead.
    let meter: RequestMeter | undefined;
    try {
      meter = repo.startMeter();
    } catch {
      console.error("cost meter setup failed", {
        category: "cost_meter",
        requestId: c.get("requestId"),
      });
    }
    const started = meter;
    c.set(
      "repo",
      started === undefined
        ? repo
        : {
            ...repo,
            forDestination: (id) => repo.forDestination(id, started),
          },
    );
    try {
      await next();
    } finally {
      if (started !== undefined) {
        try {
          const route = routeKey(c);
          // The final answer decides: a refusal (401/403) or an unmatched
          // path records nothing, even when scoped reads ran to produce it.
          const status = c.finalized ? c.res.status : 0;
          if (
            route !== UNMATCHED &&
            !UNMETERED_ROUTES.has(route) &&
            status !== 401 &&
            status !== 403
          ) {
            // HTTP has one clock: the request instant keys the day and is
            // also the collection instant (retention, collecting_since).
            const at = now();
            repo.flushMeter(started, route, at, at);
          }
        } catch {
          // The report is a side effect: a failure to record it never changes
          // the response the request already produced.
          console.error("cost meter flush failed", {
            category: "cost_meter",
            requestId: c.get("requestId"),
          });
        }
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
  app.route(
    "/v1/admin",
    adminRoutes(opts.auth, {
      plan: opts.plan ?? "free",
      rateLimiter: opts.rateLimiter,
    }),
  );
  installErrorHandlers(app);
  return app;
}
