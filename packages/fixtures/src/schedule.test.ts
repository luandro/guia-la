import { describe, expect, it } from "vitest";

import { loadBoats, loadTides } from "./loader.js";
import { parseBoatSchedules, parseTideSeries } from "./parse.js";

/**
 * Fixture contract for PR 05-3: the synthetic boat schedules carry weekday
 * masks and validity windows (the legacy #64 shape), and the tide series
 * crosses the year boundary with the 21:30 local point (the legacy #62 shape).
 * These assertions are about the fixture data, not about Phase 08 logic.
 */

describe("cotijuba boat schedule fixtures", () => {
  it("loads and validates every schedule", () => {
    const result = loadBoats("cotijuba");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toHaveLength(3);
    for (const schedule of result.value) {
      expect(schedule.source).toBe("synthetic");
      expect(schedule.timeZone).toBe("America/Belem");
      expect(schedule.days.length).toBeGreaterThan(0);
      expect(schedule.departures.length).toBeGreaterThan(0);
    }
  });

  it("carries weekday masks that differ between weekdays and weekends", () => {
    const result = loadBoats("cotijuba");
    if (!result.ok) throw new Error(result.error.message);
    const weekday = result.value.find((boat) => boat.id === "fx-boat-001");
    const weekend = result.value.find((boat) => boat.id === "fx-boat-002");
    expect(weekday?.days).toContain("mon");
    expect(weekday?.days).not.toContain("sat");
    expect(weekend?.days).toEqual(["sat", "sun"]);
  });

  it("carries an expired validity window (the #64 trap shape)", () => {
    const result = loadBoats("cotijuba");
    if (!result.ok) throw new Error(result.error.message);
    const expired = result.value.find((boat) => boat.id === "fx-boat-003");
    if (!expired) throw new Error("fx-boat-003 missing from boats.json");
    expect(expired.validUntil).toBe("2025-12-31");
    expect(expired.validUntil < "2026-12-31").toBe(true);
  });

  it("fails loudly on an unknown destination instead of an empty set", () => {
    const result = loadBoats("serra");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/unknown destination "serra"/);
  });

  it("rejects malformed schedules through the Result, never a throw", () => {
    const result = parseBoatSchedules([{ id: "fx-boat-001" }]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/boats file invalid/);
  });
});

describe("cotijuba tide series fixtures", () => {
  it("loads a synthetic series crossing the year boundary", () => {
    const result = loadTides("cotijuba");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toHaveLength(1);
    const points = result.value[0]?.points ?? [];
    expect(points.some((point) => point.at.startsWith("2026-12-31"))).toBe(
      true,
    );
    expect(points.some((point) => point.at.startsWith("2027-01-01"))).toBe(
      true,
    );
  });

  it("includes 21:30 local on 31 December, the #62 rollover edge", () => {
    const result = loadTides("cotijuba");
    if (!result.ok) throw new Error(result.error.message);
    const points = result.value[0]?.points ?? [];
    expect(points.map((point) => point.at)).toContain("2026-12-31T21:30");
  });

  it("keeps points in ascending local order", () => {
    const result = loadTides("cotijuba");
    if (!result.ok) throw new Error(result.error.message);
    const points = result.value[0]?.points ?? [];
    const at = points.map((point) => point.at);
    expect(at).toEqual([...at].sort());
  });

  it("rejects malformed series through the Result, never a throw", () => {
    const result = parseTideSeries([
      {
        id: "fx-tide-001",
        station: "Synthetic Station",
        timeZone: "America/Belem",
        source: "synthetic",
        points: [
          { at: "2026-12-31T21:30", heightM: 1, kind: "low" },
          { at: "2026-12-31T03:10", heightM: 2, kind: "high" },
        ],
      },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/tides file invalid/);
  });
});
