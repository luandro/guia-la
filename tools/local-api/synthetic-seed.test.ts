// The synthetic seed of the local API (tools/local-api). These pin the seed
// alone, with no workerd: the same pure functions the API routes use decide
// whether the rows are valid at an instant.
//
// Failure classes: (1) a string the API would serve that is not labelled
// "Synthetic", so made-up data could read as real; (2) boats or tides that
// are expired, not yet valid, or do not cover the local day of the start, as
// a seed with pinned dates becomes; (3) one boat direction only, or a
// service no read can link to its place; (4) dates that ignore the start
// time or the destination's zone.
import { describe, expect, it } from "vitest";

import {
  nextDepartures,
  parseSchedule,
  type Schedule,
} from "../../apps/api/src/boats.ts";
import { provenanceOf } from "../../apps/api/src/boat-reads.ts";
import {
  routeDetail,
  routeIdOf,
  scheduleList,
} from "../../apps/api/src/boat-schedules.ts";
import type { Provenance } from "../../apps/api/src/boat-schedules.ts";
import { parseSeries, resolveTideDay } from "../../apps/api/src/tides.ts";
import { SLUG_PATTERN } from "../../packages/core/src/index.ts";
import {
  belemDateKey,
  belemInstant,
  BELEM_TIME_ZONE,
} from "../../packages/testing/src/belem.ts";
import {
  LABEL,
  SYNTHETIC_ROUTES,
  SYNTHETIC_SOURCE,
  syntheticRows,
} from "./synthetic-seed.ts";

/** Starts at the edges of a Belem day and of the calendar. */
const STARTS = [
  "2026-12-23T00:00", // local midnight: the day has just begun
  "2026-12-23T22:00", // the UTC date is already tomorrow
  "2026-12-23T23:59", // the day's last minute: no boat is left today
  "2026-12-31T12:00", // the year's last day
  "2028-02-29T10:00", // a leap day
].map((local) => ({ local, at: belemInstant(local) }));
const at = (local: string) => belemInstant(local);
const key = (date: Date) => belemDateKey(date);

/** The local date `days` after the Belem date of `date`. */
function plusDays(date: Date, days: number): string {
  const [y, m, d] = key(date).split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

describe("syntheticRows: boats are valid on the local day of the start", () => {
  it.each(STARTS)(
    "starts at $local: every schedule parses and a boat is coming",
    ({ at: start }) => {
      const rows = syntheticRows(start);
      const parsed = rows.boatSchedules.map(parseSchedule);
      // Every schedule parses: a malformed row is never served.
      expect(parsed.every((s) => s !== null)).toBe(true);
      const schedules = parsed.filter((s): s is Schedule => s !== null);
      const result = nextDepartures(schedules, start, BELEM_TIME_ZONE, 5);
      // Never schedule_expired or schedule_invalid, whatever the clock says.
      expect(result.available).toBe(true);
      if (result.available) expect(result.departures.length).toBeGreaterThan(0);

      // The window opened before today and runs for about a year.
      const today = key(start);
      for (const s of schedules) {
        expect(s.validFrom < today).toBe(true);
        expect(s.validUntil > plusDays(start, 300)).toBe(true);
      }
    },
  );

  it.each(STARTS)(
    "starts at $local: both ways list, with provenance, and open a week",
    async ({ at: start }) => {
      const rows = syntheticRows(start);
      const parsed = rows.boatSchedules.map(parseSchedule);
      const schedules = parsed.filter((s): s is Schedule => s !== null);
      const provenance = new Map<string, Provenance>();
      for (const [index, row] of rows.boatSchedules.entries()) {
        const schedule = parsed[index];
        const p = provenanceOf(row);
        // A schedule without contract-valid provenance is never listed.
        expect(p).not.toBeNull();
        if (schedule !== undefined && schedule !== null && p !== null) {
          provenance.set(schedule.id, p);
        }
      }
      expect(provenance.size).toBe(rows.boatSchedules.length);

      const list = await scheduleList(schedules, provenance, key(start));
      expect(list.data_available).toBe(true);
      if (!list.data_available) return;
      expect(list.routes).toHaveLength(SYNTHETIC_ROUTES.length);
      for (const route of SYNTHETIC_ROUTES) {
        const id = await routeIdOf(route.from, route.to);
        // Both directions exist, and each is its own route.
        expect(list.routes.filter((r) => r.route_id === id)).toHaveLength(1);
        const group = schedules.filter(
          (s) => s.routeFrom === route.from && s.routeTo === route.to,
        );
        const detail = await routeDetail(
          group,
          provenance,
          start,
          BELEM_TIME_ZONE,
        );
        expect(detail.data.data_available).toBe(true);
        if (detail.data.data_available) {
          expect(detail.data.days).toHaveLength(7);
          expect(detail.data.days[0]?.local_date).toBe(key(start));
          expect(detail.data.days[0]?.departures.length).toBeGreaterThan(0);
        }
      }
    },
  );
});

describe("syntheticRows: the tide series covers the local day of the start", () => {
  /** What GET /tides decides for the seeded rows at an instant. */
  function tideAt(start: Date, instant: Date) {
    const rows = syntheticRows(start);
    const series = parseSeries(rows.tideObservations[0]);
    expect(series).not.toBeNull();
    const status = rows.tideFetchStatus[0];
    return resolveTideDay({
      at: instant,
      zone: BELEM_TIME_ZONE,
      series: series === null ? [] : [series],
      statuses: status
        ? [
            {
              source: status.source,
              status: status.status,
              lastSuccessAt: status.lastSuccessAt ?? null,
            },
          ]
        : [],
    });
  }

  it.each(STARTS)(
    "starts at $local: the day has points, to its last minute",
    ({ at: start }) => {
      const now = tideAt(start, start);
      expect(now.available).toBe(true);
      if (now.available) {
        expect(now.localDate).toBe(key(start));
        expect(now.points.length).toBeGreaterThan(0);
      }
      // Still covered just before the local day ends.
      const late = tideAt(start, at(key(start) + "T23:59"));
      expect(late.available).toBe(true);
    },
  );

  it("covers seven local days from the start", () => {
    const start = at("2026-12-23T12:00");
    const sixth = tideAt(start, at(plusDays(start, 6) + "T23:30"));
    expect(sixth.available).toBe(true);
    if (sixth.available) expect(sixth.localDate).toBe(plusDays(start, 6));
  });

  it("keeps its points inside the series window, strictly increasing", () => {
    const start = at("2026-12-23T12:00");
    const [row] = syntheticRows(start).tideObservations;
    expect(row).toBeDefined();
    if (!row) return;
    expect(row.fetchedAt <= start).toBe(true);
    expect(row.validFrom <= start).toBe(true);
    expect(row.validUntil > start).toBe(true);
    const times: number[] = [];
    for (const point of row.points) {
      const { at: instant, height_m: height } = point as {
        at: number;
        height_m: number;
      };
      expect(Number.isInteger(instant)).toBe(true);
      expect(instant).toBeGreaterThanOrEqual(row.validFrom.getTime());
      expect(instant).toBeLessThanOrEqual(row.validUntil.getTime());
      expect(Number.isFinite(height)).toBe(true);
      times.push(instant);
    }
    expect(times).toHaveLength(
      times.filter((t, i) => i === 0 || t > (times[i - 1] ?? 0)).length,
    );
  });
});

describe("syntheticRows: nothing reads as real", () => {
  /** Every string a visitor can read in an API answer built from the rows. */
  function visibleTexts(rows: ReturnType<typeof syntheticRows>): string[] {
    const entries = (
      content: Record<string, { name: string; summary: string } | undefined>,
    ) =>
      Object.values(content).flatMap((entry) =>
        entry ? [entry.name, entry.summary] : [],
      );
    return [
      rows.destination.name,
      ...rows.categories.flatMap((c) =>
        Object.values(c.label).map((l) => l.text),
      ),
      ...rows.places.flatMap((p) => entries(p.content)),
      ...rows.boatSchedules.flatMap((b) => [
        b.routeFrom,
        b.routeTo,
        b.operator,
      ]),
      ...rows.tideObservations.flatMap((t) => [t.stationId, t.source]),
      ...rows.localServices.flatMap((s) => entries(s.content)),
      ...[...rows.places, ...rows.boatSchedules, ...rows.localServices].map(
        (r) => r.source,
      ),
    ];
  }

  it("starts every visible string with the label", () => {
    const rows = syntheticRows(at("2026-12-23T12:00"));
    const texts = visibleTexts(rows);
    expect(texts.length).toBeGreaterThan(30);
    for (const text of texts) {
      expect(text.startsWith(LABEL), text).toBe(true);
    }
    expect(SYNTHETIC_SOURCE.startsWith(LABEL)).toBe(true);
  });

  it("serves both directions of the boat route", () => {
    const directed = new Set(
      syntheticRows(at("2026-12-23T12:00")).boatSchedules.map(
        (b) => b.routeFrom + " > " + b.routeTo,
      ),
    );
    for (const { from, to } of SYNTHETIC_ROUTES) {
      expect(directed.has(from + " > " + to)).toBe(true);
      expect(directed.has(to + " > " + from)).toBe(true);
    }
  });

  it("publishes places a read can serve, with unique slugs", () => {
    const rows = syntheticRows(at("2026-12-23T12:00"));
    const slugs = rows.places.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(rows.places.length);
    const categoryIds = new Set(rows.categories.map((c) => c.id));
    for (const place of rows.places) {
      expect(place.status).toBe("published");
      expect(place.slug).toMatch(SLUG_PATTERN);
      // The destination's default locale must have text (it is the fallback).
      expect(place.content[rows.destination.defaultLocale]?.name).toBeTruthy();
      expect(categoryIds.has(place.categoryId)).toBe(true);
    }
  });

  it("links every moto-taxi service to a seeded place and a published phone only with consent", () => {
    const rows = syntheticRows(at("2026-12-23T12:00"));
    expect(rows.localServices.length).toBeGreaterThanOrEqual(2);
    const placeIds = new Set(rows.places.map((p) => p.id));
    for (const service of rows.localServices) {
      expect(placeIds.has(service.placeId)).toBe(true);
      expect(service.status).toBe("published");
      expect(
        service.content[rows.destination.defaultLocale]?.name,
      ).toBeTruthy();
      expect(service.slug).toMatch(SLUG_PATTERN);
      if (service.contactPhone !== null || service.contactEmail !== null) {
        expect(service.contactConsent).toBe(true);
        expect(service.publishContact).toBe(true);
      }
      // Area code 00, as the widget fixtures: no Brazilian number, none real.
      if (service.contactPhone !== null) {
        expect(service.contactPhone).toMatch(/^\(00\) 0000-\d{4}$/);
        expect(service.contactPhone).not.toMatch(/\+55|\b9\d{8}\b/);
      }
    }
  });
});

describe("syntheticRows: dates follow the start time in America/Belem", () => {
  it("moves the boat window and the checked date with the start", () => {
    const june = syntheticRows(at("2026-06-01T12:00"));
    const nextJune = syntheticRows(at("2027-06-01T12:00"));
    expect(nextJune.boatSchedules[0]?.validFrom).not.toBe(
      june.boatSchedules[0]?.validFrom,
    );
    expect(nextJune.boatSchedules[0]?.validUntil).not.toBe(
      june.boatSchedules[0]?.validUntil,
    );
    expect(key(nextJune.places[0]?.checkedAt ?? new Date(0))).toBe(
      "2027-06-01",
    );
    expect(nextJune.tideObservations[0]?.validFrom.getTime()).toBeGreaterThan(
      june.tideObservations[0]?.validFrom.getTime() ?? 0,
    );
  });

  it("reads the Belem calendar date, not the UTC date", () => {
    // 23:30 and 00:10 in Belem share the UTC date 2026-12-24.
    const late = syntheticRows(at("2026-12-23T23:30"));
    const afterMidnight = syntheticRows(at("2026-12-24T00:10"));
    expect(key(late.tideObservations[0]?.validFrom ?? new Date(0))).toBe(
      "2026-12-23",
    );
    expect(
      key(afterMidnight.tideObservations[0]?.validFrom ?? new Date(0)),
    ).toBe("2026-12-24");
    expect(afterMidnight.boatSchedules[0]?.validUntil).not.toBe(
      late.boatSchedules[0]?.validUntil,
    );
  });
});
