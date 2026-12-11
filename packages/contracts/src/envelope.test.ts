import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  CACHE_CLASSES,
  ERROR_CODES,
  errorEnvelopeSchema,
  successEnvelopeSchema,
} from "./index";

const meta = {
  destination: null,
  locale: "en",
  fallback: false,
  generated_at: "2026-12-06T00:00:00.000Z",
  source: "api",
  valid_until: null,
  cache: "no-store",
};

describe("envelope contracts", () => {
  it("error codes and cache classes are the agreed lists", () => {
    expect([...CACHE_CLASSES]).toEqual([
      "public-short",
      "public-static",
      "no-store",
      "private-no-store",
    ]);
    expect(ERROR_CODES).toContain("not_found");
  });

  it("success schema accepts a valid envelope and rejects extras and bad meta", () => {
    const s = successEnvelopeSchema(z.object({ a: z.number() }));
    expect(s.safeParse({ data: { a: 1 }, meta }).success).toBe(true);
    expect(s.safeParse({ data: { a: 1 }, meta, extra: 1 }).success).toBe(false);
    expect(
      s.safeParse({ data: { a: 1 }, meta: { ...meta, cache: "public" } })
        .success,
    ).toBe(false);
  });

  it("error schema accepts only listed codes", () => {
    const e = (code: string) => ({
      error: { code, reason: "r", message: "m", requestId: "id" },
    });
    expect(errorEnvelopeSchema.safeParse(e("internal_error")).success).toBe(
      true,
    );
    expect(errorEnvelopeSchema.safeParse(e("made_up")).success).toBe(false);
  });

  it("imports neither db nor Cloudflare types (spec req. 5)", () => {
    const dir = import.meta.dirname;
    for (const f of readdirSync(dir).filter(
      (x) => x.endsWith(".ts") && !x.endsWith(".test.ts"),
    )) {
      expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(
        /@guia-la\/db|@cloudflare|drizzle/,
      );
    }
  });
});
