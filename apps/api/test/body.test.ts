// The JSON body reader of the write routes (07-6a): JSON only, and never more
// than the cap, whether the request announces its size or not.
import { describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { isJsonContentType, MAX_BODY_BYTES, readJsonBody } from "../src/body";
import { testBindings } from "./helpers.test-helper";

/** A route that only reports what the reader made of the request body. */
function readerApp() {
  const app = createApp();
  app.post("/v1/t/body", async (c) => c.json(await readJsonBody(c)));
  return app;
}

async function read(body: string | null, contentType?: string) {
  const init: RequestInit = { method: "POST", body: body ?? undefined };
  if (contentType !== undefined) {
    init.headers = { "content-type": contentType };
  }
  const res = await readerApp().request(
    "/v1/t/body",
    init,
    await testBindings(),
  );
  return res.json();
}

describe("isJsonContentType", () => {
  it.each([
    ["application/json", true],
    ["application/json; charset=utf-8", true],
    ["Application/JSON", true],
    ["application/json;charset=UTF-8", true],
    ["text/plain", false],
    ["text/json", false],
    ["application/ld+json", false],
    ["application/vnd.api+json", false],
    ["application/x-www-form-urlencoded", false],
    ["", false],
    ["json", false],
  ])("%s is JSON: %s", (value, expected) => {
    expect(isJsonContentType(value)).toBe(expected);
  });
  it("an absent header is not JSON", () => {
    expect(isJsonContentType(undefined)).toBe(false);
  });
});

describe("readJsonBody", () => {
  it("parses a JSON body of any shape", async () => {
    expect(await read('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(await read("[]")).toEqual({ ok: true, value: [] });
    expect(await read("null")).toEqual({ ok: true, value: null });
    expect(await read('"text"', "application/json; charset=utf-8")).toEqual({
      ok: true,
      value: "text",
    });
    // UTF-8 text survives.
    const value = { name: "Praia do Sol" };
    expect(await read(JSON.stringify(value))).toEqual({ ok: true, value });
  });

  it("refuses text that is not JSON, and an empty body", async () => {
    for (const text of ["", "   ", "not json", "{", "slug=x", "undefined"]) {
      expect(await read(text), JSON.stringify(text)).toEqual({
        ok: false,
        reason: "not_json",
      });
    }
    expect(await read(null)).toEqual({ ok: false, reason: "not_json" });
  });

  it("takes a body of exactly the cap and refuses one byte more", async () => {
    expect(MAX_BODY_BYTES).toBe(32 * 1024);
    // ASCII, so characters are bytes: {"pad":"xxxx"}
    const atCap = `{"pad":"${"x".repeat(MAX_BODY_BYTES - 10)}"}`;
    expect(atCap.length).toBe(MAX_BODY_BYTES);
    expect(await read(atCap)).toMatchObject({ ok: true });
    const over = `{"pad":"${"x".repeat(MAX_BODY_BYTES - 9)}"}`;
    expect(over.length).toBe(MAX_BODY_BYTES + 1);
    expect(await read(over)).toEqual({ ok: false, reason: "too_large" });
    // Far over the cap too, and with no Content-Length the caller could trust.
    expect(await read(`{"pad":"${"x".repeat(MAX_BODY_BYTES * 4)}"}`)).toEqual({
      ok: false,
      reason: "too_large",
    });
  });
});
