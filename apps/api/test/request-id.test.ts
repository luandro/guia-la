import { describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { REQUEST_ID_RE, testBindings } from "./helpers.test-helper";

async function id(inbound?: string, path = "/v1/meta/build") {
  const headers = new Headers();
  if (inbound !== undefined) headers.set("x-request-id", inbound);
  const res = await createApp().request(
    path,
    { headers },
    await testBindings(),
  );
  return res.headers.get("x-request-id");
}

describe("request id", () => {
  it("echoes a sane inbound id", async () => {
    expect(await id("abc-123_X.y")).toBe("abc-123_X.y");
    expect(await id("a".repeat(64))).toBe("a".repeat(64));
  });

  it("generates one when absent", async () => {
    const a = await id();
    expect(a).toMatch(REQUEST_ID_RE);
    expect(await id()).not.toBe(a);
  });

  it.each(["a".repeat(65), "a b", "a/b", "\xe4bc", "a,b", ""])(
    "regenerates for a bad inbound id %j",
    async (bad) => {
      const out = await id(bad);
      expect(out).not.toBe(bad);
      expect(out).toMatch(REQUEST_ID_RE);
    },
  );

  it("is on error responses too", async () => {
    expect(await id("keep-1", "/v1/missing")).toBe("keep-1");
  });
});
