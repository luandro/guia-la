import { errorEnvelopeSchema } from "@guia-la/contracts";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app";
import { cache } from "../src/middleware/cache";
import { testBindings } from "./helpers.test-helper";

const SECRET = "sk_live_FAKE0123456789abcdef";

async function call(
  app: ReturnType<typeof createApp>,
  path: string,
  init?: RequestInit,
) {
  const res = await app.request(path, init, await testBindings());
  return { res, text: await res.clone().text() };
}

describe("error envelope", () => {
  it("an unhandled throw is a 500 envelope with no stack, SQL or secret", async () => {
    const app = createApp();
    app.get("/v1/boom", () => {
      throw new Error(`SELECT * FROM places WHERE token = '${SECRET}' failed`);
    });
    const { res, text } = await call(app, "/v1/boom");
    expect(res.status).toBe(500);
    const body = errorEnvelopeSchema.parse(JSON.parse(text));
    expect(body.error.code).toBe("internal_error");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
    expect(text).not.toContain("SELECT * FROM");
    expect(text).not.toContain(SECRET);
    expect(text).not.toMatch(/\n\s+at |stack|\.ts:\d+/);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("an error behind a public cache class is still no-store", async () => {
    const app = createApp();
    app.get("/v1/boom2", cache("public-short"), () => {
      throw new Error("x");
    });
    const { res } = await call(app, "/v1/boom2");
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("an HTTPException maps to its code and never leaks its message", async () => {
    const app = createApp();
    app.get("/v1/deny", () => {
      throw new HTTPException(403, { message: SECRET });
    });
    const { res, text } = await call(app, "/v1/deny");
    expect(res.status).toBe(403);
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe(
      "forbidden",
    );
    expect(text).not.toContain(SECRET);
  });

  it("unknown path is a not_found envelope, no-store", async () => {
    const { res, text } = await call(createApp(), "/v1/nope");
    expect(res.status).toBe(404);
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe(
      "not_found",
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("wrong method on a mounted path is 405 with Allow", async () => {
    const { res, text } = await call(createApp(), "/v1/meta/build", {
      method: "POST",
    });
    expect(res.status).toBe(405);
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe(
      "method_not_allowed",
    );
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});

describe("405 with middleware registered on an exact path", () => {
  it("app.use on a mounted path stays 405 with Allow for an unsupported method", async () => {
    const app = createApp();
    app.use("/v1/meta/build", async (_c, next) => {
      await next();
    });
    const { res } = await call(app, "/v1/meta/build", { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });

  it("a catch-all app.all endpoint answers every method, so no 405", async () => {
    const app = createApp();
    app.all("/*", (c) => c.notFound());
    const { res } = await call(app, "/v1/meta/build", { method: "POST" });
    expect(res.status).toBe(404);
  });
});

describe("error handling hardening", () => {
  it("logs a fixed category, never the error name or message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const app = createApp();
      app.get("/v1/leaky", () => {
        const e = new Error("msg-" + SECRET);
        e.name = "Name-" + SECRET;
        throw e;
      });
      await call(app, "/v1/leaky");
      const logged = JSON.stringify(spy.mock.calls);
      expect(logged).toContain("unhandled_error");
      expect(logged).not.toContain(SECRET);
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    [
      "a string",
      () => {
        throw "plain-" + SECRET;
      },
    ],
    [
      "an object",
      () => {
        throw { a: SECRET };
      },
    ],
    [
      "null",
      () => {
        throw null;
      },
    ],
    ["a rejected non-Error", () => Promise.reject("rej-" + SECRET)],
  ])("%s thrown is a generic 500 envelope", async (_n, handler) => {
    const app = createApp();
    app.get("/v1/odd", handler as never);
    const { res, text } = await call(app, "/v1/odd");
    expect(res.status).toBe(500);
    const body = errorEnvelopeSchema.parse(JSON.parse(text));
    expect(body.error.code).toBe("internal_error");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
    expect(text).not.toContain(SECRET);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    [406, "bad_request"],
    [413, "bad_request"],
    [415, "bad_request"],
    [418, "bad_request"],
    [429, "rate_limited"],
  ])("HTTPException %i keeps its status", async (status, code) => {
    const app = createApp();
    app.get("/v1/h", () => {
      throw new HTTPException(status as 406);
    });
    const { res, text } = await call(app, "/v1/h");
    expect(res.status).toBe(status);
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe(code);
  });

  it("a handler calling c.notFound() is 404, not 405", async () => {
    const app = createApp();
    app.get("/v1/gone", (c) => c.notFound());
    const { res, text } = await call(app, "/v1/gone");
    expect(res.status).toBe(404);
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe(
      "not_found",
    );
  });

  it("a trailing slash stays 404", async () => {
    const { res } = await call(createApp(), "/v1/meta/build/");
    expect(res.status).toBe(404);
  });

  it("HEAD counts as GET: allowed on a GET route, 405 on a POST-only route", async () => {
    const app = createApp();
    app.post("/v1/only-post", (c) => c.text("x"));
    expect(
      (await call(app, "/v1/meta/build", { method: "HEAD" })).res.status,
    ).toBe(200);
    const { res } = await call(app, "/v1/only-post", { method: "HEAD" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("an app.all route allows every method, so no 405", async () => {
    const app = createApp();
    app.all("/v1/anyone", (c) => c.notFound());
    const { res } = await call(app, "/v1/anyone", { method: "PUT" });
    expect(res.status).toBe(404);
  });
});
