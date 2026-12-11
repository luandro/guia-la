import { describe, expect, it } from "vitest";

import { tidePointsSchema as apiSchema } from "../../../apps/api/src/tides";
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

describe("tidePointsSchema", () => {
  it("agrees with the database schema on accepted and rejected shapes", () => {
    const good = [{ at: 1796540000000, height_m: 2.4 }];
    const vectors: unknown[] = [
      good,
      [...good, { at: 1796560000000, height_m: 0.3 }],
      [],
      [
        { at: 5, height_m: 1 },
        { at: 4, height_m: 1 },
      ],
      [
        { at: 5, height_m: 1 },
        { at: 5, height_m: 1 },
      ],
      [{ at: "2026-12-06T03:10", height_m: 1 }],
      [{ at: 0, height_m: 1 }],
      [{ at: 1.5, height_m: 1 }],
      [{ at: 5, height_m: Number.NaN }],
      [{ at: 5, height_m: Infinity }],
      [{ at: 5 }],
      "x",
      null,
    ];
    for (const v of vectors) {
      expect(apiSchema.safeParse(v).success, JSON.stringify(v)).toBe(
        tidePointsSchema.safeParse(v).success,
      );
    }
  });
});
