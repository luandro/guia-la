import { createRepositoryContext } from "@guia-la/db";

import { createApp } from "./app";
import { internalErrorResponse } from "./middleware/error";

const app = createApp();

// The only file that sees env: it builds the repository context and hands the
// app { repo }, never the binding. A missing binding fails closed with a
// generic 500 envelope.
export default {
  async fetch(
    request: Request,
    env: Parameters<typeof createRepositoryContext>[0],
    ctx: Parameters<typeof app.fetch>[2],
  ) {
    let repo;
    try {
      repo = createRepositoryContext(env);
    } catch {
      return internalErrorResponse();
    }
    try {
      return await app.fetch(request, { repo }, ctx);
    } catch {
      return internalErrorResponse();
    }
  },
};
