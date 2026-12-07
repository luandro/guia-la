import { successEnvelopeSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createApp } from "../src/app";
import { ok } from "../src/envelope";
import { cache } from "../src/middleware/cache";
import { testBindings } from "./helpers.test-helper";

function appWithClasses() {
  const app = createApp();
  for (const cls of [
    "public-short",
    "public-static",
    "no-store",
    "private-no-store",
  ] as const) {
    app.get("/v1/t/" + cls, cache(cls), (c) => ok(c, { x: 1 }));
  }
  app.get("/v1/t/bad", cache("public-short"), (c) => c.json({ error: 1 }, 400));
  return app;
}
const schema = successEnvelopeSchema(z.object({ x: z.number() }));

describe("cache classes", () => {
  it.each([
    ["public-short", /^public, max-age=\d{1,3}$/],
    ["public-static", /^public, max-age=\d+$/],
    ["no-store", /^no-store$/],
    ["private-no-store", /^private, no-store$/],
  ])("%s sets its header and meta.cache", async (cls, re) => {
    const res = await appWithClasses().request(
      "/v1/t/" + cls,
      {},
      await testBindings(),
    );
    expect(res.headers.get("cache-control")).toMatch(re);
    expect(schema.parse(await res.json()).meta.cache).toBe(cls);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it.each([
    ["authorization", "Bearer x"],
    ["cookie", "a=b"],
    ["cf-access-jwt-assertion", "x.y.z"],
  ])("a request with %s never gets a public header", async (name, value) => {
    const res = await appWithClasses().request(
      "/v1/t/public-short",
      { headers: { [name]: value } },
      await testBindings(),
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("a 4xx under a public class is no-store", async () => {
    const res = await appWithClasses().request(
      "/v1/t/bad",
      {},
      await testBindings(),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  // Locale is a query parameter (already in the URL cache key), so no
  // Accept-Language here; a route keyed by that header must add it itself.
  it.each(["public-short", "public-static"])(
    "%s varies on every credential header",
    async (cls) => {
      const res = await appWithClasses().request(
        "/v1/t/" + cls,
        {},
        await testBindings(),
      );
      expect(res.headers.get("vary")).toBe(
        "Authorization, Cookie, Cf-Access-Jwt-Assertion",
      );
    },
  );

  it("a route without a cache class fails closed to no-store", async () => {
    const app = appWithClasses();
    app.get("/v1/t/unclassified", (c) => c.text("x"));
    app.all("/v1/t/unclassified-all", (c) => c.text("x"));
    for (const p of ["unclassified", "unclassified-all"]) {
      const res = await app.request("/v1/t/" + p, {}, await testBindings());
      expect(res.headers.get("cache-control"), p).toBe("no-store");
    }
  });

  it("keeps a Vary the route already set and adds the credential headers", async () => {
    const app = appWithClasses();
    app.get("/v1/t/vary", cache("public-short"), (c) => {
      c.header("Vary", "Accept-Language");
      return ok(c, { x: 1 });
    });
    const res = await app.request("/v1/t/vary", {}, await testBindings());
    const vary = (res.headers.get("vary") ?? "")
      .split(",")
      .map((v) => v.trim().toLowerCase());
    expect(vary).toEqual(
      expect.arrayContaining([
        "accept-language",
        "authorization",
        "cookie",
        "cf-access-jwt-assertion",
      ]),
    );
  });

  it("each response carries its own request id", async () => {
    const app = appWithClasses();
    const ids: string[] = [];
    for (const id of ["caller-one", "caller-two"]) {
      const res = await app.request(
        "/v1/t/public-short",
        { headers: { "x-request-id": id } },
        await testBindings(),
      );
      expect(res.headers.get("cache-control")).toBe("public, max-age=60");
      ids.push(res.headers.get("x-request-id") ?? "");
    }
    expect(ids).toEqual(["caller-one", "caller-two"]);
  });
});

describe("Vary handling", () => {
  const varyOf = async (set: string[]) => {
    const app = createApp();
    app.get("/v1/t/v", cache("public-short"), (c) => {
      for (const v of set) c.header("Vary", v, { append: true });
      return ok(c, { x: 1 });
    });
    const res = await app.request("/v1/t/v", {}, await testBindings());
    return res.headers.get("vary");
  };

  it("keeps a standalone Vary: * unchanged", async () => {
    expect(await varyOf(["*"])).toBe("*");
  });

  it("keeps * when mixed with other values", async () => {
    expect(await varyOf(["Accept-Language, *"])).toBe("Accept-Language, *");
  });

  it("matches existing credential values case-insensitively without duplicates", async () => {
    const vary =
      (await varyOf(["authorization, COOKIE, Accept-Language"])) ?? "";
    const parts = vary.split(",").map((v) => v.trim().toLowerCase());
    expect(parts.sort()).toEqual([
      "accept-language",
      "authorization",
      "cf-access-jwt-assertion",
      "cookie",
    ]);
  });

  it("collapses duplicate values the route set", async () => {
    const vary = (await varyOf(["Accept-Language, accept-language"])) ?? "";
    const parts = vary.split(",").map((v) => v.trim().toLowerCase());
    expect(parts.filter((p) => p === "accept-language")).toHaveLength(1);
  });
});
