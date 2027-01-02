import { createRepositoryContext } from "@guia-la/db";
import type { RepositoryContext, RequestMeter } from "@guia-la/db";

import { createApp } from "./app";
import type { AccessEnv } from "./auth/access-config";
import { readAccessConfig } from "./auth/access-config";
import { createJwksKeySource } from "./auth/jwks";
import { systemClock } from "./clock";
import type { IngestDeps, TargetOutcome } from "./ingest/job";
import type { WeatherOutcome } from "./ingest/weather-job";
import { internalErrorResponse } from "./middleware/error";
import { readPlan } from "./plan";
import { rehearse } from "./rehearse";
import {
  handleScheduled,
  jsonLog,
  realTimers,
  scheduledJobAllowed,
  scheduledRoute,
} from "./scheduled";
import type { ScheduledEventLike } from "./scheduled";

/**
 * The deployment bindings of the plan flag (07-14): a plain var and the
 * optional rate-limit binding. Read here only, like every other binding.
 */
interface PlanEnv {
  CF_PLAN?: unknown;
  RATE_LIMITER?: unknown;
}

/**
 * The var that names the one scheduled job a deployment may start
 * (scheduled.ts, issue #228). Read here only, like every other binding.
 */
interface JobsEnv {
  SCHEDULED_JOBS?: unknown;
}

// The first use of the app is paid while the Worker starts (rehearse.ts). It
// saves time and decides nothing, so nothing waits for it: if it failed or
// never ended, the Worker would start all the same.
rehearse().catch(() => {});

// The only file that sees env: it builds the repository context and reads the
// Access configuration, then passes both to createApp (one app per request),
// never the binding. A missing binding fails closed with a generic 500 envelope;
// missing Access bindings fail closed with 401 on every /v1/admin route. The
// scheduled handler refuses a job its site does not name before it touches the
// database; every other run lets a binding error reject, and a weather run
// with a target in error rejects the same way: the cron run is marked failed,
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
    env: Parameters<typeof createRepositoryContext>[0] & PlanEnv & JobsEnv,
  ) {
    // The second lock on each job; the first is the cron a launch sends. The
    // var names the one job this deployment may start. So a tide cron that
    // arrives anyway starts nothing on any launched site, and so does a
    // weather cron that outlived the weather being on: the cron isn't part of
    // a version, so going back to one whose settings name no job keeps it.
    // Both stop here, before a repository exists: nothing is asked of a
    // provider and nothing is written.
    if (!scheduledJobAllowed(event.cron, env.SCHEDULED_JOBS)) {
      // A refused cron is one of the two known ones (scheduledJobAllowed), so
      // what is logged is a fixed expression, never a stranger's text.
      jsonLog({ event: "scheduled_job_refused", cron: event.cron });
      return [];
    }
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
): Promise<TargetOutcome[] | WeatherOutcome[]> {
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
          scheduledRoute(event.cron),
          new Date(event.scheduledTime),
          runDeps.now(),
        );
      } catch {
        // A failed run still counted what it could; its own error is the one
        // that surfaces, never this one.
        console.error("cost meter flush failed", {
          category: "cost_meter",
          route: scheduledRoute(event.cron),
        });
      }
    }
  }
}
