import { createRepositoryContext } from "@guia-la/db";
import type { RepositoryContext } from "@guia-la/db";

import { createApp } from "./app";
import type { AccessEnv } from "./auth/access-config";
import { readAccessConfig } from "./auth/access-config";
import { createJwksKeySource } from "./auth/jwks";
import { systemClock } from "./clock";
import { TIDE_INGEST_CRON } from "./ingest/cron";
import type { IngestDeps, TargetOutcome } from "./ingest/job";
import { internalErrorResponse } from "./middleware/error";
import { handleScheduled, jsonLog, realTimers } from "./scheduled";
import type { ScheduledEventLike } from "./scheduled";

// The only file that sees env: it builds the repository context and reads the
// Access configuration, then passes both to createApp (one app per request),
// never the binding. A missing binding fails closed with a generic 500 envelope;
// missing Access bindings fail closed with 401 on every /v1/admin route. The
// scheduled handler lets a binding error reject: the cron run is marked failed,
// never half done.
export default {
  async fetch(
    request: Request,
    env: Parameters<typeof createRepositoryContext>[0] & AccessEnv,
    ctx: Parameters<ReturnType<typeof createApp>["fetch"]>[2],
  ) {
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
      return await createApp({ repo, auth }).fetch(request, undefined, ctx);
    } catch {
      return internalErrorResponse();
    }
  },
  async scheduled(
    event: ScheduledEventLike,
    env: Parameters<typeof createRepositoryContext>[0],
  ) {
    return dispatchScheduled(event, createRepositoryContext(env));
  },
};

/**
 * One scheduled dispatch with its meter: the cron's own route key, charged to
 * the destinations the run writes for. The flush is a side effect: it never
 * decides the run's outcome.
 */
export async function dispatchScheduled(
  event: ScheduledEventLike,
  repo: RepositoryContext,
  deps: IngestDeps = { now: systemClock, ...realTimers, log: jsonLog },
): Promise<TargetOutcome[]> {
  // One meter for the whole dispatch: every destination the run writes for
  // is counted under the cron's route, never a requested path.
  const meter = repo.startMeter();
  try {
    return await handleScheduled(
      event,
      { ...repo, forDestination: (id) => repo.forDestination(id, meter) },
      { deps },
    );
  } finally {
    // A failed run still counts what it did; its error is not swallowed.
    // An unreadable scheduledTime had no work to count.
    if (Number.isFinite(event.scheduledTime)) {
      repo.flushMeter(
        meter,
        "SCHEDULED " + TIDE_INGEST_CRON,
        new Date(event.scheduledTime),
      );
    }
  }
}
