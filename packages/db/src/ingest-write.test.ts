// The two tide ingest write methods (07-9): one series upsert plus one status
// upsert in an atomic batch, one failure status statement, and the SQL guards
// that make a late or replayed result harmless.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { D1Like, Repository } from "./repository";
import { seedDestination, seedRows } from "./test-support";

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 6, 12);
let d1: ReturnType<typeof createTestD1>;
let repo: Repository;

/** Every tide row, whatever its window (1 .. the Date maximum). */
const allSeries = () => repo.tideObservations.window(1, 8.64e15, 100);

const input = (
  over: Partial<Parameters<Repository["tideIngest"]["storeSeries"]>[0]> = {},
) => ({
  stationId: "st",
  source: "prov",
  fetchedAt: T0,
  attemptedAt: T0,
  validFrom: T0,
  validUntil: T0 + 24 * H,
  points: [
    { at: T0 + H, height_m: 1.2 },
    { at: T0 + 2 * H, height_m: 0.4 },
  ],
  ...over,
});

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  const d = await seedDestination(d1, {
    id: "d-a",
    slug: "cotijuba",
    name: "Cotijuba",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: "America/Belem",
  });
  repo = forDestination(d1, d);
  d1.resetInvocation();
});

describe("tideIngest.storeSeries", () => {
  it("writes one row with destination_id, source, fetched_at, window", async () => {
    expect(await repo.tideIngest.storeSeries(input())).toBe("stored");
    const rows = await allSeries();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      destinationId: "d-a",
      stationId: "st",
      source: "prov",
      fetchedAt: new Date(T0),
      validFrom: new Date(T0),
      validUntil: new Date(T0 + 24 * H),
      points: [
        { at: T0 + H, height_m: 1.2 },
        { at: T0 + 2 * H, height_m: 0.4 },
      ],
    });
  });

  it("same (station, valid_from) and same fetched_at twice is idempotent", async () => {
    expect(await repo.tideIngest.storeSeries(input())).toBe("stored");
    const [first] = await allSeries();
    expect(await repo.tideIngest.storeSeries(input())).toBe("superseded");
    const rows = await allSeries();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(first?.id);
  });

  it("older fetched_at never overwrites newer", async () => {
    const T2 = T0 + 10_000;
    await repo.tideIngest.storeSeries(
      input({
        fetchedAt: T2,
        attemptedAt: T2,
        points: [{ at: T2, height_m: 9 }],
      }),
    );
    expect(
      await repo.tideIngest.storeSeries(
        input({ fetchedAt: T0, attemptedAt: T0 }),
      ),
    ).toBe("superseded");
    const rows = await allSeries();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      fetchedAt: new Date(T2),
      points: [{ at: T2, height_m: 9 }],
    });
  });

  it("newer fetched_at replaces points, id unchanged", async () => {
    await repo.tideIngest.storeSeries(input());
    const [first] = await allSeries();
    const T2 = T0 + 10_000;
    expect(
      await repo.tideIngest.storeSeries(
        input({
          fetchedAt: T2,
          attemptedAt: T2,
          points: [{ at: T2, height_m: 9 }],
        }),
      ),
    ).toBe("stored");
    const rows = await allSeries();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(first?.id);
    expect(rows[0]).toMatchObject({
      fetchedAt: new Date(T2),
      points: [{ at: T2, height_m: 9 }],
    });
  });

  it("an older late result with a different valid_from is also superseded", async () => {
    const T2 = T0 + 10_000;
    await repo.tideIngest.storeSeries(
      input({
        fetchedAt: T2,
        attemptedAt: T2,
        validFrom: T2,
        validUntil: T2 + H,
        points: [{ at: T2 + 1000, height_m: 1 }],
      }),
    );
    expect(
      await repo.tideIngest.storeSeries(
        input({ fetchedAt: T0, attemptedAt: T0 }),
      ),
    ).toBe("superseded");
    expect(await allSeries()).toHaveLength(1);
  });

  it("a superseded late retry leaves both tables byte-identical", async () => {
    const T2 = T0 + 10_000;
    await repo.tideIngest.storeSeries(
      input({ fetchedAt: T2, attemptedAt: T2 }),
    );
    const seriesBefore = JSON.stringify(await allSeries());
    const statusBefore = JSON.stringify(await repo.tideFetchStatus.list());
    // Run A is older but its successful attempt is later than B's: the series
    // is superseded, so its status must not move either.
    expect(
      await repo.tideIngest.storeSeries(
        input({ fetchedAt: T0, attemptedAt: T2 + 30_000 }),
      ),
    ).toBe("superseded");
    expect(JSON.stringify(await allSeries())).toBe(seriesBefore);
    expect(JSON.stringify(await repo.tideFetchStatus.list())).toBe(
      statusBefore,
    );
  });

  it("an equal replay does not clear a failure at the same timestamp", async () => {
    await repo.tideIngest.storeSeries(input());
    await repo.tideIngest.recordFailure({
      source: "prov",
      attemptAt: T0 + 5_000,
      reason: "provider_error",
    });
    const statusBefore = JSON.stringify(
      await repo.tideFetchStatus.bySource("prov"),
    );
    expect(
      await repo.tideIngest.storeSeries(input({ attemptedAt: T0 + 5_000 })),
    ).toBe("superseded");
    expect(JSON.stringify(await repo.tideFetchStatus.bySource("prov"))).toBe(
      statusBefore,
    );
  });

  it("a failing status statement rolls the series back", async () => {
    // The batch runs the real series statement, then a status statement the
    // ok_has_success CHECK rejects: the series must not survive.
    const prepared: string[] = [];
    // Recorded by the fake batch and asserted after the await: an expect()
    // inside it would reject with its own error, which the outer
    // rejects.toThrow() would accept as the expected failure.
    let batchCount = 0;
    let batchSql: string[] = [];
    const failing: D1Like = {
      prepare: (sql) => {
        prepared.push(sql);
        return d1.prepare(sql);
      },
      batch: async (statements: never[]) => {
        batchCount = statements.length;
        batchSql = [...prepared];
        const [series] = statements;
        return d1.batch([
          series as never,
          d1.prepare(
            "INSERT INTO tide_fetch_status (destination_id, source, last_attempt_at, status) VALUES ('d-rb', 'prov', 1, 'ok')",
          ),
        ]);
      },
    };
    const d = await seedDestination(failing, {
      id: "d-rb",
      slug: "rollback",
      name: "Rollback",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });
    const repoRb = forDestination(failing, d);
    const seriesBefore = JSON.stringify(
      await repoRb.tideObservations.window(1, 8.64e15, 100),
    );
    const statusBefore = JSON.stringify(await repoRb.tideFetchStatus.list());
    prepared.length = 0;
    await expect(repoRb.tideIngest.storeSeries(input())).rejects.toThrow(
      /CHECK constraint failed: tide_fetch_status_ok_has_success/,
    );
    // One atomic batch, series first and its status second: a non-atomic
    // two-batch implementation, or a swapped order, fails here.
    expect(batchCount).toBe(2);
    expect(batchSql[1]).toContain("tide_fetch_status");
    expect(
      JSON.stringify(await repoRb.tideObservations.window(1, 8.64e15, 100)),
    ).toBe(seriesBefore);
    expect(JSON.stringify(await repoRb.tideFetchStatus.list())).toBe(
      statusBefore,
    );
  });
});

describe("tideIngest status", () => {
  it("success sets status ok with last_success_at = last_attempt_at", async () => {
    await repo.tideIngest.storeSeries(input({ attemptedAt: T0 + 5_000 }));
    expect(await repo.tideFetchStatus.bySource("prov")).toMatchObject({
      status: "ok",
      lastAttemptAt: new Date(T0 + 5_000),
      lastSuccessAt: new Date(T0 + 5_000),
      failureReason: null,
    });
  });

  it("a newer fetched_at on the same valid_from leaves status ok at that attempt", async () => {
    await repo.tideIngest.storeSeries(input());
    const T2 = T0 + 10_000;
    expect(
      await repo.tideIngest.storeSeries(
        input({
          fetchedAt: T2,
          attemptedAt: T2,
          points: [{ at: T2, height_m: 9 }],
        }),
      ),
    ).toBe("stored");
    expect(await repo.tideFetchStatus.bySource("prov")).toMatchObject({
      status: "ok",
      lastAttemptAt: new Date(T2),
      lastSuccessAt: new Date(T2),
      failureReason: null,
    });
  });

  it("recordFailure keeps last_success_at, writes failed+reason, leaves tide_observations byte-identical", async () => {
    await repo.tideIngest.storeSeries(input());
    const before = JSON.stringify(await allSeries());
    await repo.tideIngest.recordFailure({
      source: "prov",
      attemptAt: T0 + 60_000,
      reason: "provider_error",
    });
    expect(JSON.stringify(await allSeries())).toBe(before);
    expect(await repo.tideFetchStatus.bySource("prov")).toMatchObject({
      status: "failed",
      failureReason: "provider_error",
      lastAttemptAt: new Date(T0 + 60_000),
      lastSuccessAt: new Date(T0),
    });
  });

  it("an older failure never rewinds a newer status", async () => {
    const T2 = T0 + 10_000;
    await repo.tideIngest.storeSeries(
      input({ fetchedAt: T2, attemptedAt: T2 }),
    );
    await repo.tideIngest.recordFailure({
      source: "prov",
      attemptAt: T0,
      reason: "provider_error",
    });
    expect(await repo.tideFetchStatus.bySource("prov")).toMatchObject({
      status: "ok",
      lastAttemptAt: new Date(T2),
    });
  });

  it("writes in A never touch B", async () => {
    const b = await seedDestination(d1, {
      id: "d-b",
      slug: "serra",
      name: "Serra",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });
    await seedRows(d1, b, "tideObservations", [
      {
        id: "t-b",
        stationId: "st",
        source: "seed-b",
        fetchedAt: new Date(T0),
        validFrom: new Date(T0),
        validUntil: new Date(T0 + 24 * H),
        points: [{ at: T0 + 1000, height_m: 2 }],
      },
    ]);
    await seedRows(d1, b, "tideFetchStatus", [
      {
        source: "prov",
        lastAttemptAt: new Date(T0),
        lastSuccessAt: new Date(T0),
        status: "ok",
        failureReason: null,
      },
    ]);
    const repoB = forDestination(d1, b);
    const seriesB = JSON.stringify(
      await repoB.tideObservations.window(1, 8.64e15, 100),
    );
    const statusB = JSON.stringify(await repoB.tideFetchStatus.list());

    await repo.tideIngest.storeSeries(input());
    await repo.tideIngest.recordFailure({
      source: "prov",
      attemptAt: T0 + 60_000,
      reason: "provider_error",
    });

    expect(await allSeries()).toHaveLength(1);
    expect(
      JSON.stringify(await repoB.tideObservations.window(1, 8.64e15, 100)),
    ).toBe(seriesB);
    expect(JSON.stringify(await repoB.tideFetchStatus.list())).toBe(statusB);
  });

  it("a newer fetch in another destination never supersedes A", async () => {
    const b = await seedDestination(d1, {
      id: "d-b",
      slug: "serra",
      name: "Serra",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });
    const newer = T0 + 100_000;
    await seedRows(d1, b, "tideObservations", [
      {
        id: "t-b",
        stationId: "st",
        source: "prov-b",
        fetchedAt: new Date(newer),
        validFrom: new Date(newer),
        validUntil: new Date(newer + 24 * H),
        points: [{ at: newer + 1000, height_m: 2 }],
      },
    ]);
    await seedRows(d1, b, "tideFetchStatus", [
      {
        source: "prov",
        lastAttemptAt: new Date(newer),
        lastSuccessAt: new Date(newer),
        status: "ok",
        failureReason: null,
      },
    ]);
    const repoB = forDestination(d1, b);
    const seriesB = JSON.stringify(
      await repoB.tideObservations.window(1, 8.64e15, 100),
    );
    const statusB = JSON.stringify(await repoB.tideFetchStatus.list());

    // B's fetch is strictly newer on the same station: A must still store.
    expect(await repo.tideIngest.storeSeries(input())).toBe("stored");
    expect(
      JSON.stringify(await repoB.tideObservations.window(1, 8.64e15, 100)),
    ).toBe(seriesB);
    expect(JSON.stringify(await repoB.tideFetchStatus.list())).toBe(statusB);
  });

  it("rejects bad input before SQL", async () => {
    const bad: [string, () => Promise<unknown>][] = [
      [
        "empty station",
        () => repo.tideIngest.storeSeries(input({ stationId: "" })),
      ],
      [
        "NaN instant",
        () => repo.tideIngest.storeSeries(input({ fetchedAt: NaN })),
      ],
      [
        "reversed window",
        () =>
          repo.tideIngest.storeSeries(
            input({ validFrom: T0 + 10, validUntil: T0 }),
          ),
      ],
      [
        "empty points",
        () => repo.tideIngest.storeSeries(input({ points: [] })),
      ],
      [
        "5001 points",
        () =>
          repo.tideIngest.storeSeries(
            input({
              points: Array.from({ length: 5001 }, (_, i) => ({
                at: T0 + i + 1,
                height_m: 1,
              })),
            }),
          ),
      ],
      [
        "a point outside the window",
        () =>
          repo.tideIngest.storeSeries(
            input({ points: [{ at: T0 + 25 * H, height_m: 1 }] }),
          ),
      ],
    ];
    const before = await allSeries();
    for (const [, call] of bad) {
      await expect(call()).rejects.toThrow(RangeError);
      expect(await allSeries()).toEqual(before);
    }
  });
});
