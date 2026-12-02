import { describe, expect, it } from "vitest";

import {
  boatScheduleFileSchema,
  boatScheduleSchema,
  tideSeriesFileSchema,
  tideSeriesSchema,
} from "./schedule.js";

/** A minimal valid schedule; each test mutates the field it guards. */
const validBoat = {
  id: "fx-boat-001",
  route: { from: "Synthetic Pier A", to: "Synthetic Pier B" },
  operator: "Synthetic River Line",
  days: ["mon", "tue", "wed", "thu", "fri"],
  departures: ["07:30", "12:30"],
  validFrom: "2026-01-05",
  validUntil: "2026-12-20",
  timeZone: "America/Belem",
  source: "synthetic",
};

const validTideSeries = {
  id: "fx-tide-001",
  station: "Synthetic Station",
  timeZone: "America/Belem",
  source: "synthetic",
  points: [
    { at: "2026-12-31T03:10", heightM: 2.4, kind: "high" },
    { at: "2026-12-31T09:25", heightM: 0.3, kind: "low" },
    { at: "2026-12-31T21:30", heightM: 0.2, kind: "low" },
    { at: "2027-01-01T04:00", heightM: 2.5, kind: "high" },
  ],
};

describe("boatScheduleSchema", () => {
  it("accepts a schedule with a weekday mask and validity window", () => {
    expect(boatScheduleSchema.safeParse(validBoat).success).toBe(true);
  });

  it("accepts an expired validity window (the legacy #64 shape)", () => {
    const result = boatScheduleSchema.safeParse({
      ...validBoat,
      validFrom: "2025-01-01",
      validUntil: "2025-12-31",
    });
    expect(result.success).toBe(true);
  });

  it("rejects an unknown weekday in the mask", () => {
    const result = boatScheduleSchema.safeParse({
      ...validBoat,
      days: ["mon", "holiday"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects a repeated weekday", () => {
    const result = boatScheduleSchema.safeParse({
      ...validBoat,
      days: ["mon", "mon"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an impossible local departure time", () => {
    expect(
      boatScheduleSchema.safeParse({ ...validBoat, departures: ["24:00"] })
        .success,
    ).toBe(false);
    expect(
      boatScheduleSchema.safeParse({ ...validBoat, departures: ["7:30"] })
        .success,
    ).toBe(false);
  });

  it("rejects an unsorted or repeated departure list", () => {
    expect(
      boatScheduleSchema.safeParse({
        ...validBoat,
        departures: ["12:30", "07:30"],
      }).success,
    ).toBe(false);
    expect(
      boatScheduleSchema.safeParse({
        ...validBoat,
        departures: ["07:30", "07:30"],
      }).success,
    ).toBe(false);
  });

  it("rejects a validity window that ends before it starts", () => {
    const result = boatScheduleSchema.safeParse({
      ...validBoat,
      validFrom: "2026-12-20",
      validUntil: "2026-01-05",
    });
    expect(result.success).toBe(false);
  });

  it("rejects an impossible calendar date and a non-Belem zone", () => {
    expect(
      boatScheduleSchema.safeParse({ ...validBoat, validUntil: "2026-02-31" })
        .success,
    ).toBe(false);
    expect(
      boatScheduleSchema.safeParse({ ...validBoat, timeZone: "UTC" }).success,
    ).toBe(false);
  });
});

describe("tideSeriesSchema", () => {
  it("accepts a series crossing the year boundary, 21:30 local included", () => {
    expect(tideSeriesSchema.safeParse(validTideSeries).success).toBe(true);
  });

  it("rejects an impossible local wall time", () => {
    const result = tideSeriesSchema.safeParse({
      ...validTideSeries,
      points: [
        { at: "2026-12-31T02:31", heightM: 1, kind: "high" },
        { at: "2026-02-31T03:00", heightM: 2, kind: "low" },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects points out of ascending local order", () => {
    const result = tideSeriesSchema.safeParse({
      ...validTideSeries,
      points: [
        { at: "2027-01-01T04:00", heightM: 2.5, kind: "high" },
        { at: "2026-12-31T21:30", heightM: 0.2, kind: "low" },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an out-of-range height or an unknown kind", () => {
    expect(
      tideSeriesSchema.safeParse({
        ...validTideSeries,
        points: [
          { at: "2026-12-31T03:10", heightM: 12, kind: "high" },
          { at: "2026-12-31T09:25", heightM: 0.3, kind: "low" },
        ],
      }).success,
    ).toBe(false);
    expect(
      tideSeriesSchema.safeParse({
        ...validTideSeries,
        points: [
          { at: "2026-12-31T03:10", heightM: 2.4, kind: "spring" },
          { at: "2026-12-31T09:25", heightM: 0.3, kind: "low" },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("fixture file schemas", () => {
  it("reject duplicate ids within one file", () => {
    expect(
      boatScheduleFileSchema.safeParse([validBoat, validBoat]).success,
    ).toBe(false);
    expect(
      tideSeriesFileSchema.safeParse([validTideSeries, validTideSeries])
        .success,
    ).toBe(false);
  });

  it("reject an empty file instead of loading zero rows", () => {
    expect(boatScheduleFileSchema.safeParse([]).success).toBe(false);
    expect(tideSeriesFileSchema.safeParse([]).success).toBe(false);
  });
});
