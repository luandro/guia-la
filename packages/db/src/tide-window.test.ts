import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { Repository } from "./repository";
import { seedDestination, seedRows } from "./test-support";

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 6);
let repo: Repository;

const series = (id: string, from: number, until: number, fetched: number) => ({
  id,
  stationId: "st-" + id,
  source: "src",
  fetchedAt: new Date(fetched),
  validFrom: new Date(from),
  validUntil: new Date(until),
  points: [{ at: from + 1, height_m: 1 }],
});

beforeEach(async () => {
  const d1 = createTestD1();
  await applyMigrations(d1);
  const d = await seedDestination(d1, {
    id: "d1",
    slug: "one",
    name: "One",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: "America/Belem",
  });
  repo = forDestination(d1, d);
  await seedRows(d1, d, "tideObservations", [
    series("old", T0 - 48 * H, T0 - 24 * H, T0 - 50 * H),
    series("mid", T0 - 24 * H, T0 + 12 * H, T0 - 30 * H),
    series("new", T0, T0 + 48 * H, T0 - 1 * H),
    series("later", T0 + 72 * H, T0 + 96 * H, T0),
  ]);
});

describe("tideObservations.window", () => {
  it("returns series overlapping the range, newest fetch first", async () => {
    const rows = await repo.tideObservations.window(T0, T0 + 24 * H - 1, 10);
    expect(rows.map((r) => r.id)).toEqual(["new", "mid"]);
  });
  it("edges are inclusive on both sides", async () => {
    const touchEnd = await repo.tideObservations.window(
      T0 - 24 * H,
      T0 - 24 * H,
      10,
    );
    expect(touchEnd.map((r) => r.id).sort()).toEqual(["mid", "old"]);
    const touchStart = await repo.tideObservations.window(
      T0 + 96 * H,
      T0 + 97 * H,
      10,
    );
    expect(touchStart.map((r) => r.id)).toEqual(["later"]);
  });
  it("limit bounds the rows", async () => {
    const rows = await repo.tideObservations.window(T0, T0 + 24 * H, 1);
    expect(rows.map((r) => r.id)).toEqual(["new"]);
  });
  it("a range with no series is empty", async () => {
    expect(
      await repo.tideObservations.window(T0 + 200 * H, T0 + 201 * H, 10),
    ).toEqual([]);
  });
});

describe("tideObservations.coveringDay", () => {
  it("returns series whose window holds the whole day, newest fetch first", async () => {
    const rows = await repo.tideObservations.coveringDay(
      T0 + 1 * H,
      T0 + 24 * H,
      T0 + 10 * H,
      10,
    );
    expect(rows.map((r) => r.id)).toEqual(["new"]);
    const early = await repo.tideObservations.coveringDay(
      T0 - 24 * H,
      T0 - 12 * H,
      T0,
      10,
    );
    // "old" ends at T0 - 24h, before this day ends: not covering.
    expect(early.map((r) => r.id)).toEqual(["mid"]);
  });
  it("valid_until is inclusive at second precision (covers when >= dayEnd - 1000)", async () => {
    // "mid" ends at T0 + 12h exactly.
    const exact = await repo.tideObservations.coveringDay(
      T0 - 12 * H,
      T0 + 12 * H + 1000,
      T0,
      10,
    );
    expect(exact.map((r) => r.id)).toContain("mid");
    const past = await repo.tideObservations.coveringDay(
      T0 - 12 * H,
      T0 + 12 * H + 1001,
      T0,
      10,
    );
    expect(past.map((r) => r.id)).not.toContain("mid");
  });
  it("a series that starts after the day start is not covering", async () => {
    const rows = await repo.tideObservations.coveringDay(
      T0 - 1,
      T0 + 12 * H,
      T0,
      10,
    );
    expect(rows.map((r) => r.id)).not.toContain("new");
  });
  it("rows fetched after fetchedBy are excluded before the limit applies", async () => {
    const rows = await repo.tideObservations.coveringDay(
      T0 + 1 * H,
      T0 + 24 * H,
      T0 - 2 * H,
      1,
    );
    expect(rows).toEqual([]);
  });
  it("limit bounds the rows", async () => {
    const rows = await repo.tideObservations.coveringDay(
      T0 - 24 * H,
      T0 - 12 * H,
      T0,
      1,
    );
    expect(rows.map((r) => r.id)).toEqual(["mid"]);
  });
});

describe("tideObservations.endedBefore", () => {
  it("is the series whose window ended last, strictly before the instant", async () => {
    expect((await repo.tideObservations.endedBefore(T0 + 100 * H))?.id).toBe(
      "later",
    );
    expect((await repo.tideObservations.endedBefore(T0 + 12 * H + 1))?.id).toBe(
      "mid",
    );
    // Strict: a window ending exactly at the instant has not ended before it.
    expect((await repo.tideObservations.endedBefore(T0 + 12 * H))?.id).toBe(
      "old",
    );
  });
  it("is null when nothing ended before", async () => {
    expect(await repo.tideObservations.endedBefore(T0 - 100 * H)).toBeNull();
  });
});
