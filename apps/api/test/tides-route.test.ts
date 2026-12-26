// GET /v1/destinations/:slug/tides (07-4c; legacy #62). The default world has
// a covering series per destination (see seed.test-helper.ts): Cotijuba's
// points are 01:00Z 6 Dec (22:00 local on 5 Dec), then 4 points on local
// Sunday 6 Dec, then 05:00Z 7 Dec (02:00 local on 7 Dec). Status A is ok,
// status B is failed. FIXED_NOW is 09:00 local on 6 Dec.
import { tideResponseSchema } from "@guia-la/contracts";
import { seedRows } from "@guia-la/db/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXED_NOW, world } from "./seed.test-helper";

type Body = ReturnType<typeof JSON.parse>;
const BASE = "/v1/destinations/cotijuba/tides";
const maxAge = (res: Response) =>
  Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1]);

interface Custom {
  series?: {
    id: string;
    source?: string;
    fetchedAt?: string;
    validFrom?: string;
    validUntil?: string;
    points?: unknown;
  }[];
  status?: {
    status: "ok" | "failed" | "stale";
    lastSuccessAt?: string | null;
    source?: string;
  };
  /** More status rows, one per source (the newest covering row has its own). */
  statuses?: {
    source: string;
    status: "ok" | "failed" | "stale";
    lastSuccessAt?: string | null;
  }[];
  /** Extra "ok" status rows of other sources (names sort before "src"). */
  otherSources?: number;
}
const SERIES_POINTS = [
  { at: Date.parse("2026-12-06T12:00:00Z"), height_m: 1.5 },
];

/** A world with no default tide rows, plus the rows of one test, in Cotijuba. */
async function custom(
  c: Custom,
  now: string | (() => Date) = FIXED_NOW.toISOString(),
) {
  const w = await world({
    now: typeof now === "string" ? () => new Date(now) : now,
    tides: false,
  });
  const rows = (c.series ?? []).map((s, i) => ({
    id: s.id,
    stationId: "st-" + s.id,
    source: s.source ?? "src",
    fetchedAt: new Date(s.fetchedAt ?? "2026-12-05T12:00:00Z"),
    validFrom: new Date(s.validFrom ?? "2026-12-01T03:00:00Z"),
    validUntil: new Date(s.validUntil ?? "2026-12-31T03:00:00Z"),
    points: (s.points ?? SERIES_POINTS) as unknown[],
    ...(i < 0 ? {} : {}),
  }));
  if (rows.length > 0) await seedRows(w.stand, w.a, "tideObservations", rows);
  const declared = [
    ...(c.status === undefined ? [] : [c.status]),
    ...(c.statuses ?? []),
  ];
  if (declared.length > 0) {
    const at = new Date("2026-12-05T12:00:00Z");
    await seedRows(
      w.stand,
      w.a,
      "tideFetchStatus",
      declared.map((s) => {
        const last =
          s.lastSuccessAt === undefined
            ? at
            : s.lastSuccessAt === null
              ? null
              : new Date(s.lastSuccessAt);
        return {
          source: s.source ?? "src",
          lastAttemptAt: at,
          lastSuccessAt: s.status === "ok" ? at : last,
          status: s.status,
          failureReason: s.status === "failed" ? "provider down" : null,
        };
      }),
    );
  }
  for (let i = 0; i < (c.otherSources ?? 0); i += 20) {
    const batch = Array.from(
      { length: Math.min(20, (c.otherSources ?? 0) - i) },
      (_, k) => ({
        source: "a-" + String(i + k).padStart(3, "0"),
        lastAttemptAt: new Date("2026-12-05T12:00:00Z"),
        lastSuccessAt: new Date("2026-12-05T12:00:00Z"),
        status: "ok" as const,
        failureReason: null,
      }),
    );
    await seedRows(w.stand, w.a, "tideFetchStatus", batch);
  }
  const res = await w.get(BASE);
  return { res, body: (await res.json()) as Body, w };
}

afterEach(() => vi.restoreAllMocks());

describe("tides: available", () => {
  it("serves the local day's points and the contract", async () => {
    const w = await world();
    const res = await w.get(BASE);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    const parsed = tideResponseSchema.parse(body);
    if (!parsed.data.data_available) throw new Error("expected available");
    expect(parsed.data.timezone).toBe("America/Belem");
    expect(parsed.data.local_date).toBe("2026-12-06");
    expect(parsed.data.points.map((p) => [p.local_time, p.height_m])).toEqual([
      ["01:10", 1.2],
      ["07:25", 1.3],
      ["13:40", 1.4],
      ["19:55", 1.5],
    ]);
    expect(parsed.data.points[0]?.at).toBe("2026-12-06T04:10:00.000Z");
    expect(parsed.data.series.valid_until).toBe("2026-12-31T02:59:59.000Z");
    expect(parsed.meta.destination).toBe("cotijuba");
    expect(body.meta.generated_at).toBe(FIXED_NOW.toISOString());
    expect(body.meta.valid_until).toBe("2026-12-07T03:00:00.000Z");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("never carries a point from another local day", async () => {
    const w = await world();
    const text = JSON.stringify(await (await w.get(BASE)).json());
    expect(text).not.toContain("2026-12-06T01:00:00"); // 22:00 on 5 Dec local
    expect(text).not.toContain("2026-12-07T05:00:00"); // 02:00 on 7 Dec local
  });

  it("21:30 local on 6 Dec (UTC already 7 Dec) is still 6 Dec", async () => {
    const w = await world({ now: () => new Date("2026-12-07T00:30:00Z") });
    const body = (await (await w.get(BASE)).json()) as Body;
    expect(body.data.local_date).toBe("2026-12-06");
    expect(body.data.points).toHaveLength(4);
  });

  it("23:59:59 is the old day with 1 s of cache; 00:00:00 is the next day", async () => {
    const edge = await world({ now: () => new Date("2026-12-07T02:59:59Z") });
    const r1 = await edge.get(BASE);
    const b1 = (await r1.json()) as Body;
    expect(b1.data.local_date).toBe("2026-12-06");
    expect(maxAge(r1)).toBe(1);
    const next = await world({ now: () => new Date("2026-12-07T03:00:00Z") });
    const r2 = await next.get(BASE);
    const b2 = (await r2.json()) as Body;
    expect(b2.data.local_date).toBe("2026-12-07");
    expect(b2.data.points.map((p: Body) => p.local_time)).toEqual(["02:00"]);
  });

  it("21:30 on 31 Dec local is that day when UTC is 1 Jan", async () => {
    const points = [
      "2026-12-31T03:10",
      "2026-12-31T09:25",
      "2026-12-31T21:30",
      "2027-01-01T04:00",
    ].map((l, i) => ({ at: Date.parse(l + ":00-03:00"), height_m: i + 1 }));
    const { body } = await custom(
      {
        series: [
          {
            id: "ny",
            validFrom: "2026-12-30T03:00:00Z",
            validUntil: "2027-01-03T03:00:00Z",
            fetchedAt: "2027-01-01T00:00:00Z",
            points,
          },
        ],
      },
      "2027-01-01T00:30:00Z",
    );
    expect(body.data.local_date).toBe("2026-12-31");
    expect(body.data.points.map((p: Body) => p.local_time)).toEqual([
      "03:10",
      "09:25",
      "21:30",
    ]);
  });

  it("a point exactly at local midnight belongs to the new day", async () => {
    const points = [
      { at: Date.parse("2026-12-07T02:59:59.999Z"), height_m: 1 },
      { at: Date.parse("2026-12-07T03:00:00.000Z"), height_m: 2 },
    ];
    const s = { series: [{ id: "m", points }] };
    const day1 = await custom(s, "2026-12-06T12:00:00Z");
    expect(day1.body.data.points.map((p: Body) => p.height_m)).toEqual([1]);
    const day2 = await custom(s, "2026-12-07T03:00:00Z");
    expect(day2.body.data.points.map((p: Body) => p.height_m)).toEqual([2]);
  });

  it("a failed latest fetch for the covering series' source is provider_failed, never served", async () => {
    const { res, body } = await custom({
      series: [{ id: "x" }],
      status: { status: "failed", lastSuccessAt: "2026-12-04T00:00:00Z" },
    });
    expect(body.data.reason).toBe("provider_failed");
    expect(body.data.last_good_fetch_at).toBe("2026-12-04T00:00:00.000Z");
    expect(JSON.stringify(body)).not.toMatch(/height_m|"points"/);
    expect(res.headers.get("cache-control")).toBe("public, max-age=15");
  });

  it("the series' final local day is still covered (valid_until is inclusive at the second)", async () => {
    const { body } = await custom(
      {
        series: [
          {
            id: "last",
            validUntil: "2026-12-31T02:59:59Z",
            fetchedAt: "2026-12-29T12:00:00Z",
            points: [{ at: Date.parse("2026-12-30T12:00:00Z"), height_m: 3 }],
          },
        ],
      },
      "2026-12-30T12:00:00Z",
    );
    expect(body.data.data_available).toBe(true);
    expect(body.data.local_date).toBe("2026-12-30");
  });

  it("51 covering series are no outage: the newest one answers", async () => {
    const series = Array.from({ length: 51 }, (_, i) => ({
      id: "s" + String(i).padStart(2, "0"),
      validFrom: new Date(
        Date.parse("2026-12-01T03:00:00Z") - i * 60_000,
      ).toISOString(),
      fetchedAt: new Date(
        Date.parse("2026-12-05T12:00:00Z") - i * 60_000,
      ).toISOString(),
      points: [{ at: Date.parse("2026-12-06T12:00:00Z"), height_m: 10 + i }],
    }));
    const { body } = await custom({ series });
    expect(body.data.data_available).toBe(true);
    expect(body.data.points.map((p: Body) => p.height_m)).toEqual([10]);
  });

  it("rows fetched after the response instant never crowd out a valid covering row", async () => {
    const future = Array.from({ length: 6 }, (_, i) => ({
      id: "f" + i,
      validFrom: new Date(
        Date.parse("2026-12-01T03:00:00Z") + i * 60_000,
      ).toISOString(),
      fetchedAt: new Date(
        Date.parse("2026-12-06T13:00:00Z") + i * 1000,
      ).toISOString(),
      points: [{ at: Date.parse("2026-12-06T12:00:00Z"), height_m: 99 }],
    }));
    const { body } = await custom({ series: [...future, { id: "ok" }] });
    expect(body.data.data_available).toBe(true);
    expect(body.data.points.map((p: Body) => p.height_m)).toEqual([1.5]);
  });

  it("more than 100 sources: the covering series' stale status (sorting 101st) is still seen", async () => {
    const { body } = await custom({
      series: [{ id: "x", source: "zzz" }],
      status: { status: "stale", source: "zzz" },
      otherSources: 101,
    });
    expect(body.data.data_available).toBe(false);
    expect(body.data.reason).toBe("stale");
  });

  it("max-age never passes the staleness horizon of the series", async () => {
    // Fetched 7 days minus 30 s ago: the answer turns stale in 30 s.
    const { res, body } = await custom({
      series: [{ id: "x", fetchedAt: "2026-11-29T12:00:30Z" }],
    });
    expect(body.data.data_available).toBe(true);
    expect(body.meta.valid_until).toBe("2026-12-06T12:00:30.000Z");
    expect(maxAge(res)).toBe(30);
  });

  it("a malformed newest covering series is series_invalid, never an older fetch", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { res, body } = await custom({
      series: [
        { id: "good", fetchedAt: "2026-12-01T00:00:00Z" },
        {
          id: "bad",
          fetchedAt: "2026-12-05T00:00:00Z",
          points: [
            { at: Date.parse("2026-12-06T13:00:00Z"), height_m: 9 },
            { at: Date.parse("2026-12-06T12:00:00Z"), height_m: 8 },
          ],
        },
      ],
      status: { status: "ok" },
    });
    expect(res.status).toBe(200);
    expect(body.data.data_available).toBe(false);
    expect(body.data.reason).toBe("series_invalid");
    expect(body.data.last_good_fetch_at).toBe("2026-12-05T12:00:00.000Z");
    expect(body.data).not.toHaveProperty("points");
    expect(JSON.stringify(body)).not.toMatch(/height_m|"points"/);
    expect(err).toHaveBeenCalledWith("response row dropped", {
      category: "contract_violation",
      kind: "tide_series",
    });
  });

  it("a stored source key over 200 characters is served, not a 500", async () => {
    const source = "s".repeat(300);
    const { res, body } = await custom({
      series: [{ id: "long", source }],
      status: { status: "ok", source },
    });
    expect(res.status).toBe(200);
    expect(body.data.data_available).toBe(true);
    expect(body.data.source).toBe(source);
  });

  it("a stored source key of a single tab is served, not a 500", async () => {
    // The schema CHECK trims spaces only, so a tab-only key is valid there.
    const { res, body } = await custom({
      series: [{ id: "tab", source: "\t" }],
      status: { status: "ok", source: "\t" },
    });
    expect(res.status).toBe(200);
    expect(body.data.data_available).toBe(true);
    expect(body.data.source).toBe("\t");
  });

  it("a malformed newest covering row is series_invalid even when an older row's source failed", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { res, body } = await custom({
      series: [
        {
          id: "bad",
          source: "new",
          fetchedAt: "2026-12-05T13:00:00Z",
          points: [
            { at: Date.parse("2026-12-06T13:00:00Z"), height_m: 9 },
            { at: Date.parse("2026-12-06T12:00:00Z"), height_m: 8 },
          ],
        },
        { id: "old", source: "old", fetchedAt: "2026-12-05T00:00:00Z" },
      ],
      statuses: [
        { source: "new", status: "ok" },
        {
          source: "old",
          status: "failed",
          lastSuccessAt: "2026-12-04T00:00:00Z",
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(body.data.data_available).toBe(false);
    expect(body.data.reason).toBe("series_invalid");
    // From the newest row's own source only, not the failed older source.
    expect(body.data.last_good_fetch_at).toBe("2026-12-05T12:00:00.000Z");
    expect(body.data).not.toHaveProperty("points");
    expect(JSON.stringify(body)).not.toMatch(/height_m|"points"/);
    expect(err).toHaveBeenCalledWith("response row dropped", {
      category: "contract_violation",
      kind: "tide_series",
    });
  });

  it("a malformed newest covering row whose own source failed is still series_invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { body } = await custom({
      series: [
        {
          id: "bad",
          source: "new",
          fetchedAt: "2026-12-05T13:00:00Z",
          points: [{ at: "garbage" }],
        },
        { id: "old", source: "old", fetchedAt: "2026-12-05T00:00:00Z" },
      ],
      statuses: [
        {
          source: "new",
          status: "failed",
          lastSuccessAt: "2026-12-03T00:00:00Z",
        },
        {
          source: "old",
          status: "failed",
          lastSuccessAt: "2026-12-05T12:00:00Z",
        },
      ],
    });
    expect(body.data.data_available).toBe(false);
    expect(body.data.reason).toBe("series_invalid");
    // Only the newest row's source is consulted: 3 Dec, not the older 5 Dec.
    expect(body.data.last_good_fetch_at).toBe("2026-12-03T00:00:00.000Z");
    expect(JSON.stringify(body)).not.toMatch(/height_m|"points"/);
  });
});

describe("tides: honest unavailable states", () => {
  const noPoints = (body: Body) => {
    expect(body.data.data_available).toBe(false);
    expect(body.data).not.toHaveProperty("points");
    expect(JSON.stringify(body)).not.toMatch(/height_m|"series"|"points"/);
  };

  it("no series: no_series, 200, no points, short cache", async () => {
    const { res, body } = await custom({});
    expect(res.status).toBe(200);
    tideResponseSchema.parse(body);
    expect(body.data).toEqual({
      data_available: false,
      reason: "no_series",
      timezone: "America/Belem",
      local_date: "2026-12-06",
      last_good_fetch_at: null,
    });
    noPoints(body);
    expect(res.headers.get("cache-control")).toBe("public, max-age=15");
  });

  it("unavailable cache is also capped by the seconds left in the day", async () => {
    const { res } = await custom({}, "2026-12-07T02:59:55Z");
    expect(maxAge(res)).toBe(5);
  });

  it("an ok status with no series still reports the last good fetch", async () => {
    const { body } = await custom({ status: { status: "ok" } });
    expect(body.data.reason).toBe("no_series");
    expect(body.data.last_good_fetch_at).toBe("2026-12-05T12:00:00.000Z");
  });

  it("a series that ended before today is stale with last_good_fetch_at", async () => {
    const { res, body } = await custom({
      series: [{ id: "old", validUntil: "2026-12-04T03:00:00Z" }],
      status: { status: "ok" },
    });
    expect(body.data.reason).toBe("stale");
    expect(body.data.last_good_fetch_at).toBe("2026-12-05T12:00:00.000Z");
    noPoints(body);
    expect(res.headers.get("cache-control")).toBe("public, max-age=15");
  });

  it("an ok status but a series older than 7 days is stale", async () => {
    const { body } = await custom({
      series: [{ id: "x", fetchedAt: "2026-11-20T00:00:00Z" }],
      status: { status: "ok", lastSuccessAt: "2026-11-20T00:00:00Z" },
    });
    expect(body.data.reason).toBe("stale");
    noPoints(body);
  });

  it("a stale status is stale", async () => {
    const { body } = await custom({
      series: [{ id: "x" }],
      status: { status: "stale" },
    });
    expect(body.data.reason).toBe("stale");
  });

  it("a series that expires while the answer is built is never served fresh", async () => {
    // Fetched 7 days minus 30 s ago at 12:00:00: the answer is fresh until
    // 12:00:30. The clock reads 12:00:31 at finalization (past the horizon).
    const times = [
      new Date("2026-12-06T12:00:00Z"),
      new Date("2026-12-06T12:00:00Z"),
      new Date("2026-12-06T12:00:31Z"),
    ];
    let calls = 0;
    const { res, body } = await custom(
      { series: [{ id: "x", fetchedAt: "2026-11-29T12:00:30Z" }] },
      () => times[Math.min(calls++, times.length - 1)] as Date,
    );
    expect(body.data.data_available).toBe(false);
    expect(body.data.reason).toBe("stale");
    expect(body.data.last_good_fetch_at).toBe("2026-11-29T12:00:30.000Z");
    expect(JSON.stringify(body)).not.toMatch(/height_m|"points"/);
    expect(res.headers.get("cache-control")).toBe("public, max-age=15");
  });

  it("future-fetched rows never hide an eligible partial series or its last good fetch", async () => {
    const future = Array.from({ length: 6 }, (_, i) => ({
      id: "f" + i,
      source: "future",
      fetchedAt: new Date(
        Date.parse("2026-12-06T13:00:00Z") + i * 1000,
      ).toISOString(),
      validFrom: "2026-12-06T00:00:00Z",
      validUntil: "2026-12-06T06:00:00Z",
      points: [{ at: Date.parse("2026-12-06T04:00:00Z"), height_m: 90 + i }],
    }));
    const { body } = await custom({
      series: [
        ...future,
        {
          id: "partial",
          validFrom: "2026-12-01T03:00:00Z",
          validUntil: "2026-12-06T06:00:00Z",
          points: [{ at: Date.parse("2026-12-06T04:00:00Z"), height_m: 1 }],
        },
      ],
      status: { status: "ok" },
    });
    expect(body.data.data_available).toBe(false);
    expect(body.data.reason).toBe("stale");
    expect(body.data.last_good_fetch_at).toBe("2026-12-05T12:00:00.000Z");
    expect(JSON.stringify(body)).not.toMatch(/height_m|"points"/);
  });

  it("a failed fetch and no covering series is provider_failed", async () => {
    const { body } = await custom({
      status: { status: "failed", lastSuccessAt: "2026-12-01T00:00:00Z" },
    });
    expect(body.data.reason).toBe("provider_failed");
    expect(body.data.last_good_fetch_at).toBe("2026-12-01T00:00:00.000Z");
    noPoints(body);
  });

  it("yesterday's series is never served as today's", async () => {
    const { body } = await custom({
      series: [
        {
          id: "y",
          validFrom: "2026-12-04T03:00:00Z",
          validUntil: "2026-12-06T02:59:59Z",
          points: [{ at: Date.parse("2026-12-05T12:00:00Z"), height_m: 6 }],
        },
      ],
    });
    noPoints(body);
  });

  it("everything failing or malformed gives no fabricated data", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // The only row covers the day and is malformed: series_invalid wins over
    // the failed status of its own source (07-4c round 4). No data either way.
    const { res, body } = await custom({
      series: [{ id: "bad", points: [{ at: "garbage" }] }],
      status: { status: "failed", lastSuccessAt: null },
    });
    expect(res.status).toBe(200);
    expect(body.data.reason).toBe("series_invalid");
    expect(body.data.last_good_fetch_at).toBeNull();
    noPoints(body);
  });

  it("a malformed non-covering row keeps its failed source status in the fallback", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // A's row overlaps the day without covering it and is malformed; B's row
    // is valid and ended before the day. A's failed status must still count.
    const { body } = await custom({
      series: [
        {
          id: "bad",
          source: "a-src",
          validFrom: "2026-12-05T03:00:00Z",
          validUntil: "2026-12-06T12:00:00Z",
          points: [{ at: "x", height_m: 1 }],
        },
        {
          id: "old",
          source: "src",
          validFrom: "2026-12-01T03:00:00Z",
          validUntil: "2026-12-04T03:00:00Z",
        },
      ],
      statuses: [
        {
          source: "a-src",
          status: "failed",
          lastSuccessAt: "2026-12-04T12:00:00Z",
        },
        { source: "src", status: "ok" },
      ],
    });
    expect(body.data.reason).toBe("provider_failed");
    expect(body.data.last_good_fetch_at).toBe("2026-12-05T12:00:00.000Z");
  });

  it("only malformed series: series_invalid, logged, last good fetch kept", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { body } = await custom({
      series: [{ id: "bad", points: [{ at: "x", height_m: 1 }] }],
      status: { status: "ok" },
    });
    expect(body.data.reason).toBe("series_invalid");
    expect(body.data.last_good_fetch_at).toBe("2026-12-05T12:00:00.000Z");
    expect(err).toHaveBeenCalledWith("response row dropped", {
      category: "contract_violation",
      kind: "tide_series",
    });
    noPoints(body);
  });
});

describe("tides: request shape", () => {
  it("rejects every query key", async () => {
    const w = await world();
    for (const q of ["?day=2026-12-01", "?at=2026-12-01", "?limit=1", "?x="]) {
      const res = await w.get(BASE + q);
      expect(res.status, q).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("an unknown destination is 404 and no-store", async () => {
    const w = await world();
    const res = await w.get("/v1/destinations/nowhere/tides");
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("a midnight crossed while building the answer re-derives the day (checked at finalization)", async () => {
    const times = [
      new Date("2026-12-07T02:59:59.400Z"),
      new Date("2026-12-07T02:59:59.500Z"),
      new Date("2026-12-07T03:00:00.500Z"),
    ];
    let calls = 0;
    const w = await world({
      now: () => times[Math.min(calls++, times.length - 1)] as Date,
    });
    calls = 0;
    const res = await w.get(BASE);
    const body = (await res.json()) as Body;
    expect(body.data.local_date).toBe("2026-12-07");
    expect(body.data.points.map((p: Body) => p.local_time)).toEqual(["02:00"]);
    expect(maxAge(res)).toBeGreaterThan(1);
  });

  it("the answer describes the moment of the response, not the request start", async () => {
    // The clock reads 23:59:59.5 local on 6 Dec first, then 00:00:00.5 on 7 Dec
    // (the reads took a second): the response is for 7 Dec.
    const times = [
      new Date("2026-12-07T02:59:59.500Z"),
      new Date("2026-12-07T03:00:00.500Z"),
    ];
    let calls = 0;
    const w = await world({
      now: () => times[Math.min(calls++, times.length - 1)] as Date,
    });
    calls = 0;
    const body = (await (await w.get(BASE)).json()) as Body;
    expect(body.data.local_date).toBe("2026-12-07");
    expect(body.data.points.map((p: Body) => p.local_time)).toEqual(["02:00"]);
    expect(body.meta.generated_at).toBe("2026-12-07T03:00:00.500Z");
  });

  it("a credentialed request is never given a public cache header", async () => {
    const w = await world();
    const res = await w.get(BASE, { headers: { authorization: "Bearer x" } });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("tides: a published table", () => {
  it("answers with the table's highs and lows, its credit, and no age limit", async () => {
    const w = await world({
      now: () => new Date("2027-10-01T15:00:00Z"),
      tides: false,
    });
    await seedRows(w.stand, w.a, "tideObservations", [
      {
        id: "t",
        stationId: "ilha-do-mosqueiro",
        source: "marinha-chm-2027",
        fetchedAt: new Date("2026-12-26T12:00:00Z"),
        validFrom: new Date("2027-10-01T03:00:00Z"),
        validUntil: new Date("2027-11-01T02:59:59Z"),
        points: [
          { at: Date.parse("2027-10-01T05:46:00-03:00"), height_m: 0.15 },
          { at: Date.parse("2027-10-01T11:19:00-03:00"), height_m: 3.85 },
        ],
      },
    ]);
    const res = await w.get(BASE);
    const { data } = tideResponseSchema.parse(await res.json());
    if (!data.data_available) throw new Error("expected available");
    expect(data.points.map((p) => [p.local_time, p.height_m, p.turn])).toEqual([
      ["05:46", 0.15, "low"],
      ["11:19", 3.85, "high"],
    ]);
    expect(data.table).toEqual({
      station: "Ilha do Mosqueiro",
      publisher: "Marinha do Brasil, Centro de Hidrografia da Marinha",
      url: "https://www.marinha.mil.br/chm/tabuas-de-mare-2027",
      license: "CC BY-ND 3.0",
      license_url: "https://creativecommons.org/licenses/by-nd/3.0/deed.pt_BR",
    });
  });

  it("adds nothing to the answer of any other source", async () => {
    const body = (await (await (await world()).get(BASE)).json()) as Body;
    expect(body.data).not.toHaveProperty("table");
    expect(body.data.points[0]).not.toHaveProperty("turn");
  });
});
