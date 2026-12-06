import { describe, expect, it } from "vitest";

import { tidePointsSchema } from "./validators";

describe("tidePointsSchema", () => {
  const ok = [
    { at: 1796540000000, height_m: 2.4 },
    { at: 1796560000000, height_m: 0.3 },
  ];
  it("accepts increasing UTC epoch-ms points", () => {
    expect(tidePointsSchema.safeParse(ok).success).toBe(true);
  });
  it("rejects empty, non-increasing, local-time, non-integer and non-finite points", () => {
    const bad: unknown[] = [
      [],
      [ok[1], ok[0]],
      [ok[0], ok[0]],
      [{ at: "2026-12-06T03:10", height_m: 1 }],
      [{ at: 0, height_m: 1 }],
      [{ at: 1.5, height_m: 1 }],
      [{ at: 1796540000000, height_m: Number.NaN }],
      [{ at: 1796540000000, height_m: Infinity }],
      [{ at: 1796540000000 }],
    ];
    for (const b of bad)
      expect(tidePointsSchema.safeParse(b).success).toBe(false);
  });
});
