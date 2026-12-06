import { errorEnvelopeSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import worker from "../src/index";
import { testBindings } from "./helpers.test-helper";

const ctx = { waitUntil() {}, passThroughOnException() {} } as never;

describe("worker entry", () => {
  it("serves the app with a repository built from env.DB", async () => {
    const { stand } = await testBindings();
    const res = await worker.fetch(
      new Request("https://x.test/v1/meta/build"),
      { DB: stand },
      ctx,
    );
    expect(res.status).toBe(200);
  });

  it("fails closed with a clean 500 envelope when the binding is missing", async () => {
    const res = await worker.fetch(
      new Request("https://x.test/v1/meta/build"),
      {},
      ctx,
    );
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe(
      "internal_error",
    );
    const { code, reason, message } = JSON.parse(text).error;
    expect(`${code} ${reason} ${message}`).not.toMatch(
      /DB|binding|repository/i,
    );
  });
});
