import type { MiddlewareHandler } from "hono";

import type { ApiEnv } from "../app";

const SANE = /^[A-Za-z0-9._-]{1,64}$/;

/** Accepts a bounded, header-safe inbound x-request-id, else generates one. */
export const requestId = (): MiddlewareHandler<ApiEnv> => async (c, next) => {
  const inbound = c.req.header("x-request-id");
  const id =
    inbound !== undefined && SANE.test(inbound) ? inbound : crypto.randomUUID();
  c.set("requestId", id);
  c.header("X-Request-Id", id);
  await next();
  c.res.headers.set("X-Request-Id", id);
};
