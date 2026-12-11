import { createRepositoryContext } from "@guia-la/db";
import type { RepositoryContext, RequestMeter } from "@guia-la/db";

import { createApp } from "./app";
import type { AccessEnv } from "./auth/access-config";
import { readAccessConfig } from "./auth/access-config";
import { createJwksKeySource } from "./auth/jwks";
import { systemClock } from "./clock";
import { TIDE_INGEST_CRON } from "./ingest/cron";
import type { IngestDeps, TargetOutcome } from "./ingest/job";
import { internalErrorResponse } from "./middleware/error";
import { readPlan } from "./plan";
import { handleScheduled, jsonLog, realTimers } from "./scheduled";
import type { ScheduledEventLike } from "./scheduled";

/**
 * The deployment bindings of the plan flag (07-14): a plain var and the
 * optional rate-limit binding. Read here only, like every other binding.
 */
interface PlanEnv {
  CF_PLAN?: unknown;
  RATE_LIMITER?: unknown;
}

// The only file that sees env: it builds the repository context and reads the
// Access configuration, then passes both to createApp (one app per request),
// never the binding. A missing binding fails closed with a generic 500 envelope;
// missing Access bindings fail closed with 401 on every /v1/admin route. The
// scheduled handler lets a binding error reject: the cron run is marked failed,
// never half done.
export default {
  async fetch(
    request: Request,
    env: Parameters<typeof createRepositoryContext>[0] & AccessEnv & PlanEnv,
    ctx: Parameters<ReturnType<typeof createApp>["fetch"]>[2],
  ) {
    // One read per invocation: the plan never changes mid-request.
    const plan = readPlan(env.CF_PLAN);
    let repo;
    try {
      repo = createRepositoryContext(env);
    } catch {
      return internalErrorResponse();
    }
    let auth;
    try {
      const config = readAccessConfig(env);
      // The key source uses the global fetch unless one is injected; the
      // keyset is cached per certs URL across requests.
      auth =
        config === null
          ? undefined
          : {
              config,
              keys: createJwksKeySource({
                certsUrl: config.certsUrl,
                now: Date.now,
              }),
            };
    } catch {
      // Unreadable Access bindings: no admin route will answer.
      auth = undefined;
    }
    try {
      return await createApp({
        repo,
        auth,
        plan,
        rateLimiter: env.RATE_LIMITER,
      }).fetch(request, undefined, ctx);
    } catch {
      return internalErrorResponse();
    }
  },
  async scheduled(
    event: ScheduledEventLike,
    env: Parameters<typeof createRepositoryContext>[0] & PlanEnv,
  ) {
    return dispatchScheduled(event, createRepositoryContext(env), {
      plan: readPlan(env.CF_PLAN),
    });
  },
};

/**
 * One scheduled dispatch with its meter: the cron's own route key, charged to
 * the destinations the run writes for. The meter is a side effect: a setup or
 * flush failure never decides the run's outcome.
 */
export async function dispatchScheduled(
  event: ScheduledEventLike,
  repo: RepositoryContext,
  deps: Partial<IngestDeps> = {},
): Promise<TargetOutcome[]> {
  // The entry passes only what it knows (the plan); a test passes its own
  // clock, timers and log. Each key falls back with ??, so an explicit
  // undefined never replaces a real default.
  const runDeps: IngestDeps = {
    now: deps.now ?? systemClock,
    sleep: deps.sleep ?? realTimers.sleep,
    timeout: deps.timeout ?? realTimers.timeout,
    log: deps.log ?? jsonLog,
    plan: deps.plan,
  };
  // One meter for the whole dispatch: every destination the run writes for
  // is counted under the cron's route, never a requested path.
  let meter: RequestMeter | undefined;
  try {
    meter = repo.startMeter();
  } catch {
    console.error("cost meter setup failed", { category: "cost_meter" });
  }
  const started = meter;
  try {
    return await handleScheduled(
      event,
      started === undefined
        ? repo
        : { ...repo, forDestination: (id) => repo.forDestination(id, started) },
      { deps: runDeps },
    );
  } finally {
    if (started !== undefined && Number.isFinite(event.scheduledTime)) {
      try {
        // The event time keys the day (a delayed run still counts its day);
        // now is when this isolate collected it.
        repo.flushMeter(
          started,
          "SCHEDULED " + TIDE_INGEST_CRON,
          new Date(event.scheduledTime),
          runDeps.now(),
        );
      } catch {
        // A failed run still counted what it could; its own error is the one
        // that surfaces, never this one.
        console.error("cost meter flush failed", {
          category: "cost_meter",
          route: "SCHEDULED " + TIDE_INGEST_CRON,
        });
      }
    }
  }
}
