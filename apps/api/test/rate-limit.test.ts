// The admin write rate limit (07-14): a no-op unless the plan is paid AND the
// RATE_LIMITER binding exists, keyed by the verified Access identity (a hash,
// never the raw email or the caller's IP), a 429 envelope when the binding
// refuses, and never a check for a read or for a request the Access token
// already refused.
import { errorEnvelopeSchema } from "@guia-la/contracts";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app";
import { staticKeySource } from "../src/auth/jwks";
import { ok } from "../src/envelope";
import { accessAuth } from "../src/middleware/auth";
import { rateLimit } from "../src/middleware/rate-limit";
import type { CfPlan } from "../src/plan";
import {
  adminPost,
  counts,
  errorCode,
  placeBody,
} from "./admin/places.test-helper";
import { accessConfig, accessKeys } from "./auth/keys.test-helper";
import { TOKEN } from "./auth/route.test-helper";
import { EDITORS, FIXED_NOW, world } from "./seed.test-helper";

const EMAIL = EDITORS.a;

/** The key the middleware must use: "editor:" and the hex SHA-256 of the email. */
async function editorKey(email: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(email),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return "editor:" + hex;
}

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

/**
 * A tiny app with the Access check and the middleware in front of one write
 * and one read. `identity: false` leaves the Access check out, for the case
 * where the limit runs with no verified identity at all.
 */
async function probeApp(
  plan: CfPlan,
  binding: unknown,
  opts: { identity?: boolean } = {},
) {
  const ring = await accessKeys();
  const app = createApp({ plan, now: () => FIXED_NOW });
  if (opts.identity !== false) {
    app.use(
      "/v1/probe/*",
      accessAuth({
        config: accessConfig(),
        keys: staticKeySource(ring.jwks()),
      }),
    );
  }
  app.use("/v1/probe/*", rateLimit(plan, binding));
  app.post("/v1/probe/write", (c) => ok(c, { wrote: true }));
  app.get("/v1/probe/read", (c) => ok(c, { read: true }));
  return {
    app,
    token: () => ring.token({ email: EMAIL }),
  };
}

type Probe = Awaited<ReturnType<typeof probeApp>>;

const write = async (probe: Probe, extra: Record<string, string> = {}) =>
  probe.app.request("/v1/probe/write", {
    method: "POST",
    headers: { [TOKEN]: await probe.token(), ...extra },
  });

const read = async (probe: Probe) =>
  probe.app.request("/v1/probe/read", {
    headers: { [TOKEN]: await probe.token() },
  });

describe("rateLimit middleware", () => {
  it("the free plan with a binding never calls it", async () => {
    const binding = bindingOf(false);
    const res = await write(await probeApp("free", binding));
    expect(res.status).toBe(200);
    expect(binding.keys).toEqual([]);
  });

  it("the paid plan without a binding never calls one", async () => {
    const res = await write(await probeApp("paid", undefined));
    expect(res.status).toBe(200);
  });

  it("keys the check by the verified identity, hashed, and goes on", async () => {
    const binding = bindingOf(true);
    const res = await write(await probeApp("paid", binding), {
      "cf-connecting-ip": "203.0.113.7",
    });
    expect(res.status).toBe(200);
    expect(binding.keys).toEqual([await editorKey(EMAIL)]);
    expect(binding.keys[0]).not.toContain(EMAIL);
    expect(binding.keys[0]).not.toContain("203.0.113.7");
  });

  it("paid with a refusing binding answers the 429 envelope", async () => {
    const binding = bindingOf(false);
    const res = await write(await probeApp("paid", binding));
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = errorEnvelopeSchema.parse(await res.json());
    expect(body.error.code).toBe("rate_limited");
  });

  it("only write methods are checked", async () => {
    const binding = bindingOf(false);
    const res = await read(await probeApp("paid", binding));
    expect(res.status).toBe(200);
    expect(binding.keys).toEqual([]);
  });

  it("a refusing binding never blocks a free-plan write", async () => {
    const binding = bindingOf(false);
    const res = await write(await probeApp("free", binding));
    expect(res.status).toBe(200);
  });

  it("a binding that throws lets the request through, logging no identity", async () => {
    const logged: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
      logged.push(args);
    });
    try {
      const key = await editorKey(EMAIL);
      const binding = {
        limit: async () => {
          throw new Error("binding down");
        },
      };
      const res = await write(await probeApp("paid", binding));
      expect(res.status).toBe(200);
      const text = JSON.stringify(logged);
      expect(text).toContain("rate_limit");
      expect(text).not.toContain(EMAIL);
      expect(text).not.toContain(key);
    } finally {
      spy.mockRestore();
    }
  });

  it("with no verified identity it skips the limit instead of crashing", async () => {
    const binding = bindingOf(false);
    const probe = await probeApp("paid", binding, { identity: false });
    const res = await probe.app.request("/v1/probe/write", { method: "POST" });
    expect(res.status).toBe(200);
    expect(binding.keys).toEqual([]);
  });

  it("an unauthenticated write is a 401 before the limit, never a check", async () => {
    const binding = bindingOf(false);
    const probe = await probeApp("paid", binding);
    const res = await probe.app.request("/v1/probe/write", {
      method: "POST",
    });
    expect(res.status).toBe(401);
    expect(binding.keys).toEqual([]);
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

  it("a paid deployment with a passing binding writes, keyed by the identity", async () => {
    const binding = bindingOf(true);
    const w = await world({ plan: "paid", rateLimiter: binding });
    const res = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    expect(res.status).toBe(201);
    expect(binding.keys).toEqual([await editorKey(EDITORS.a)]);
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
