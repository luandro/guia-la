import { createRepositoryContext } from "@guia-la/db";

import { createApp } from "./app";
import type { AccessEnv } from "./auth/access-config";
import { internalErrorResponse } from "./middleware/error";

// The only file that sees env: it builds the repository context and passes it
// to createApp (one app per request), never the binding. A missing binding fails closed with a
// generic 500 envelope.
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
    try {
      return await createApp({ repo }).fetch(request, undefined, ctx);
    } catch {
      return internalErrorResponse();
    }
  },
};
