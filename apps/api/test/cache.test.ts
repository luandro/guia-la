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
});
