import { createRepositoryContext } from "@guia-la/db";

import { createApp } from "./app";
import { systemClock } from "./clock";
import { internalErrorResponse } from "./middleware/error";
import { handleScheduled, jsonLog, realTimers } from "./scheduled";
import type { ScheduledEventLike } from "./scheduled";

// The only file that sees env: it builds the repository context and passes it
// to createApp (one app per request), never the binding. A missing binding fails closed with a
// generic 500 envelope. The scheduled handler lets a binding error reject: the cron run is
// marked failed, never half done.
export default {
  async fetch(
    request: Request,
    env: Parameters<typeof createRepositoryContext>[0],
    ctx: Parameters<ReturnType<typeof createApp>["fetch"]>[2],
  ) {
    let repo;
    try {
      repo = createRepositoryContext(env);
    } catch {
      return internalErrorResponse();
    }
    try {
      return await createApp({ repo }).fetch(request, undefined, ctx);
    } catch {
      return internalErrorResponse();
    }
  },
  async scheduled(
    event: ScheduledEventLike,
    env: Parameters<typeof createRepositoryContext>[0],
  ) {
    const repo = createRepositoryContext(env);
    await handleScheduled(event, repo, {
      deps: { now: systemClock, ...realTimers, log: jsonLog },
    });
  },
};
