// The admin write rate limit (07-14): a no-op unless the plan is paid AND the
// RATE_LIMITER binding exists, a 429 envelope when the binding refuses, and
// never a check for a read or for a request the Access token already refused.
import { errorEnvelopeSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { ok } from "../src/envelope";
import { rateLimit } from "../src/middleware/rate-limit";
import type { CfPlan } from "../src/plan";
import {
  adminPost,
  counts,
  errorCode,
  placeBody,
} from "./admin/places.test-helper";
import { EDITORS, world } from "./seed.test-helper";

/** A RATE_LIMITER stand-in that records the key of every check. */
function bindingOf(answer: boolean) {
  const keys: string[] = [];
  return {
    keys,
    limit: async ({ key }: { key: string }) => {
      keys.push(key);
      return { success: answer };
    },
  };
}

/** A tiny app with the middleware in front of one write and one read. */
function probeApp(plan: CfPlan, binding: unknown) {
  const app = createApp({ plan });
  app.use("/v1/probe/*", rateLimit(plan, binding));
  app.post("/v1/probe/write", (c) => ok(c, { wrote: true }));
  app.get("/v1/probe/read", (c) => ok(c, { read: true }));
  return app;
}

const write = (
  app: ReturnType<typeof probeApp>,
  headers: Record<string, string> = {},
) => app.request("/v1/probe/write", { method: "POST", headers });

describe("rateLimit middleware", () => {
  it("the free plan with a binding never calls it", async () => {
    const binding = bindingOf(false);
    const res = await write(probeApp("free", binding));
    expect(res.status).toBe(200);
    expect(binding.keys).toEqual([]);
  });

  it("the paid plan without a binding never calls one", async () => {
    const res = await write(probeApp("paid", undefined));
    expect(res.status).toBe(200);
  });

  it("paid with a passing binding calls limit() with the caller key and goes on", async () => {
    const binding = bindingOf(true);
    const res = await write(probeApp("paid", binding), {
      "cf-connecting-ip": "203.0.113.7",
    });
    expect(res.status).toBe(200);
    expect(binding.keys).toEqual(["203.0.113.7"]);
  });

  it("paid with a refusing binding answers the 429 envelope", async () => {
    const binding = bindingOf(false);
    const res = await write(probeApp("paid", binding));
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = errorEnvelopeSchema.parse(await res.json());
    expect(body.error.code).toBe("rate_limited");
  });

  it("only write methods are checked", async () => {
    const binding = bindingOf(false);
    const res = await probeApp("paid", binding).request("/v1/probe/read");
    expect(res.status).toBe(200);
    expect(binding.keys).toEqual([]);
  });

  it("a refusing binding never blocks a free-plan write", async () => {
    const binding = bindingOf(false);
    const res = await write(probeApp("free", binding));
    expect(res.status).toBe(200);
  });

  it("a binding that throws lets the request through", async () => {
    const binding = {
      limit: async () => {
        throw new Error("binding down");
      },
    };
    const res = await write(probeApp("paid", binding));
    expect(res.status).toBe(200);
  });
});

describe("rate limit wiring on admin writes", () => {
  it("a free deployment with a binding never calls it", async () => {
    const binding = bindingOf(false);
    const w = await world({ rateLimiter: binding });
    const res = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    expect(res.status).toBe(201);
    expect(binding.keys).toEqual([]);
  });

  it("a paid deployment with a passing binding writes", async () => {
    const binding = bindingOf(true);
    const w = await world({ plan: "paid", rateLimiter: binding });
    const res = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    expect(res.status).toBe(201);
    expect(binding.keys).toHaveLength(1);
  });

  it("a refused admin write is a 429 envelope and writes nothing", async () => {
    const binding = bindingOf(false);
    const w = await world({ plan: "paid", rateLimiter: binding });
    const before = await counts(w);
    const res = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    expect(res.status).toBe(429);
    expect(await errorCode(res)).toBe("rate_limited");
    expect(await counts(w)).toEqual(before);
  });

  it("an unauthenticated write is refused before the limit is asked", async () => {
    const binding = bindingOf(false);
    const w = await world({ plan: "paid", rateLimiter: binding });
    const res = await adminPost(w, "cotijuba", undefined, placeBody());
    expect(res.status).toBe(401);
    expect(binding.keys).toEqual([]);
  });
});
