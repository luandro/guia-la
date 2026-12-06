import { Hono } from "hono";
import type { CacheClass } from "@guia-la/contracts";

import { injectedBuildInfo, parseBuildInfo } from "./build-info";
import { defaultNoStore } from "./middleware/cache";
import { installErrorHandlers, normalizeThrown } from "./middleware/error";
import { requestId } from "./middleware/request-id";
import { metaRoutes } from "./routes/v1/meta";

/** Hono env: per-request variables only. Bindings stay in the Worker entry. */
export interface ApiEnv {
  Variables: {
    requestId: string;
    cacheClass: CacheClass;
    now: () => Date;
  };
}

export interface AppOptions {
  /** Untrusted build info (defaults to the bundler-injected value). */
  buildInfo?: unknown;
  now?: () => Date;
}

export function createApp(opts: AppOptions = {}) {
  const app = new Hono<ApiEnv>();
  const now = opts.now ?? (() => new Date());
  app.use("*", requestId());
  app.use("*", normalizeThrown());
  app.use("*", defaultNoStore());
  app.use("*", async (c, next) => {
    c.set("now", now);
    await next();
  });
  app.route(
    "/v1/meta",
    metaRoutes(parseBuildInfo(opts.buildInfo ?? injectedBuildInfo())),
  );
  installErrorHandlers(app);
  return app;
}
