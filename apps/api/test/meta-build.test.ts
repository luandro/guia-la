import { buildInfoSchema, successEnvelopeSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { testBindings } from "./helpers.test-helper";

const schema = successEnvelopeSchema(buildInfoSchema);

describe("GET /v1/meta/build", () => {
  it("returns unknown explicitly when nothing is injected", async () => {
    const res = await createApp().request(
      "/v1/meta/build",
      {},
      await testBindings(),
    );
    expect(res.status).toBe(200);
    const body = schema.parse(await res.json());
    expect(body.data).toEqual({
      commit: "unknown",
      builtAt: "unknown",
      migrationHash: "unknown",
    });
    expect(body.meta.cache).toBe("public-short");
    expect(res.headers.get("cache-control")).toMatch(/^public, max-age=\d+$/);
  });

  it("reports injected build info", async () => {
    const buildInfo = {
      commit: "3567efe",
      builtAt: "2026-12-06T21:00:00Z",
      migrationHash: "abc123",
    };
    const res = await createApp({ buildInfo }).request(
      "/v1/meta/build",
      {},
      await testBindings(),
    );
    expect(schema.parse(await res.json()).data).toEqual(buildInfo);
  });

  it("never echoes a malformed injected value", async () => {
    const buildInfo = { commit: "x\ny", builtAt: 5, migrationHash: "" };
    const res = await createApp({ buildInfo }).request(
      "/v1/meta/build",
      {},
      await testBindings(),
    );
    expect(schema.parse(await res.json()).data).toEqual({
      commit: "unknown",
      builtAt: "unknown",
      migrationHash: "unknown",
    });
  });
});
