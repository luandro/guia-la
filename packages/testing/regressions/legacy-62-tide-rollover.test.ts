import { readFileSync } from "node:fs";

import { belemInstant } from "@guia-la/testing/belem";
import { describe, expect, it } from "vitest";

import { resolveTideDay } from "../../../apps/api/src/tides";
import type { Series } from "../../../apps/api/src/tides";

/**
 * Trap `legacy-62-tide-rollover` (legacy issue #62) — ACTIVE.
 *
 * Failure class: a tide lookup computes the date key in UTC, so after 21:00
 * local (UTC-3) it shows the next day's tide.
 *
 * The behaviour lives server-side in `apps/api/src/tides.ts`
 * (`resolveTideDay`); the widget only renders the API response. The fixture
 * series crosses 31 Dec to 1 Jan with a point at 21:30 local on 31 Dec. Every
 * case passes an explicit instant and the America/Belem zone.
 */

const ZONE = "America/Belem";

interface FixtureSeries {
  id: string;
  station: string;
  source: string;
  points: { at: string; heightM: number }[];
}

function fixtureSeries(): Series {
  const file = new URL("../../fixtures/cotijuba/tides.json", import.meta.url);
  const [raw] = JSON.parse(readFileSync(file, "utf8")) as FixtureSeries[];
  if (raw === undefined) throw new Error("tide fixture is empty");
  return {
    id: raw.id,
    stationId: raw.station,
    source: raw.source,
    fetchedAt: belemInstant("2026-12-30T12:00"),
    validFrom: belemInstant("2026-12-30T00:00"),
    validUntil: belemInstant("2027-01-02T00:00"),
    points: raw.points.map((p) => ({
      at: belemInstant(p.at).getTime(),
      heightM: p.heightM,
    })),
  };
}
const status = [
  {
    source: "synthetic",
    status: "ok" as const,
    lastSuccessAt: belemInstant("2026-12-30T12:00"),
  },
];
const at = (local: string) =>
  resolveTideDay({
    at: belemInstant(local),
    zone: ZONE,
    series: [fixtureSeries()],
    statuses: status,
  });

describe("legacy-62-tide-rollover (#62: UTC date key shows the wrong tide day after 21:00 local)", () => {
  it("21:30 local on 31 Dec is that local tide day, not 1 Jan", () => {
    // 21:30 Belem is 00:30Z on 1 Jan.
    const r = at("2026-12-31T21:30");
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.localDate).toBe("2026-12-31");
    expect(r.points.map((p) => p.heightM)).toEqual([2.4, 0.3, 2.6, 0.2]);
    // None of the 1 January points is shown on 31 December.
    expect(
      r.points.every((p) => p.at < belemInstant("2027-01-01T00:00").getTime()),
    ).toBe(true);
  });

  it("the first minute of 1 Jan local is the new tide day", () => {
    const r = at("2027-01-01T00:00");
    expect(r.available && r.localDate).toBe("2027-01-01");
    expect(r.available && r.points.map((p) => p.heightM)).toEqual([
      2.5, 0.4, 2.7,
    ]);
  });

  it("a day outside the series is unavailable, not the nearest day's tide", () => {
    const r = at("2027-01-05T12:00");
    expect(r.available).toBe(false);
  });
});
