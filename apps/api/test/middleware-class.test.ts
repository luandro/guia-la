import { describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { ApiHono } from "../src/hono";
import { mountedRoutes as mounted } from "../src/route-table";
import { testBindings } from "./helpers.test-helper";

const mw = async (_c: unknown, next: () => Promise<void>) => {
  await next();
};

describe("middleware classification is per app and route entry", () => {
  it("a function used as middleware in another app is still an endpoint here", () => {
    const shared = (c: { text: (s: string) => Response }) => c.text("x");
    const other = new ApiHono();
    other.use("*", shared as never);
    const app = createApp();
    app.all("/*", shared as never);
    expect(mounted(app)).toContainEqual({ method: "ALL", path: "/*" });
  });

  it("the same function as use() and as all() in one app: only the all() entry counts", () => {
    const app = new ApiHono();
    app.use("/a", mw as never);
    app.all("/b", mw as never);
    expect(mounted(app)).toEqual([{ method: "ALL", path: "/b" }]);
  });

  it("use() in a mounted ApiHono sub-app stays middleware; its endpoints stay endpoints", () => {
    const sub = new ApiHono();
    sub.use("*", mw as never);
    sub.get("/x", (c) => c.text("x"));
    const app = new ApiHono();
    app.route("/v1/sub", sub);
    expect(mounted(app)).toEqual([{ method: "GET", path: "/v1/sub/x" }]);
  });

  it("use() in a sub-app with its own onError stays middleware after mounting", () => {
    const sub = new ApiHono();
    sub.onError((_e, c) => c.text("e", 500));
    sub.use("*", mw as never);
    sub.get("/x", (c) => c.text("x"));
    const app = new ApiHono();
    app.route("/v1/sub", sub);
    expect(mounted(app)).toEqual([{ method: "GET", path: "/v1/sub/x" }]);
  });

  it("nested mounts keep the marker", () => {
    const leaf = new ApiHono();
    leaf.onError((_e, c) => c.text("e", 500));
    leaf.use("*", mw as never);
    leaf.get("/x", (c) => c.text("x"));
    const mid = new ApiHono();
    mid.route("/m", leaf);
    const app = new ApiHono();
    app.route("/v1", mid);
    expect(mounted(app)).toEqual([{ method: "GET", path: "/v1/m/x" }]);
  });

  it("exact-path use() in an onError sub-app does not turn 405 into 404", async () => {
    const sub = new ApiHono();
    sub.onError((_e, c) => c.text("e", 500));
    sub.use("/build", mw as never);
    sub.get("/build", (c) => c.text("x"));
    const app = createApp();
    app.route("/v1/sub", sub);
    const res = await app.request(
      "/v1/sub/build",
      { method: "POST" },
      await testBindings(),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });

  it("a shared function does not hide a catch-all endpoint from the 405 check", async () => {
    const shared = (c: { notFound: () => Response }) => c.notFound();
    const other = new ApiHono();
    other.use("*", shared as never);
    const app = createApp();
    app.all("/*", shared as never);
    const res = await app.request(
      "/v1/meta/build",
      { method: "POST" },
      await testBindings(),
    );
    expect(res.status).toBe(404);
  });

  it("exact-path use() through basePath() does not turn 405 into 404", async () => {
    const app = createApp();
    app.basePath("/v1").use("/meta/build", mw as never);
    const res = await app.request(
      "/v1/meta/build",
      { method: "POST" },
      await testBindings(),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });

  it("mounting a basePath() view of the same app keeps middleware marked", async () => {
    const app = createApp();
    app.use("/v1/meta/build", mw as never);
    app.route("/dup", app.basePath("/"));
    const res = await app.request(
      "/dup/v1/meta/build",
      { method: "POST" },
      await testBindings(),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });

  it("exact-path use() through nested basePath() does not turn 405 into 404", async () => {
    const app = createApp();
    app
      .basePath("/v1")
      .basePath("/meta")
      .use("/build", mw as never);
    const res = await app.request(
      "/v1/meta/build",
      { method: "POST" },
      await testBindings(),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});
