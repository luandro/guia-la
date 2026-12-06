import { errorEnvelopeSchema } from "@guia-la/contracts";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it } from "vitest";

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
    expect(res.headers.get("allow")).toBe("GET");
  });
});
