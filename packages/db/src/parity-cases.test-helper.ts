// Plain async cases (no test-runner import) that run the repository against a
// D1-shaped handle: on the node:sqlite stand-in under Vitest and on workerd
// through tools/d1-parity. Each takes a fresh, empty database.
import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { D1Like } from "./repository";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function setup(db: D1Like) {
  await applyMigrations(db as never);
  const ab = await seedAB(db);
  return {
    a: forDestination(db, ab.a),
    b: forDestination(db, ab.b),
    ids: abIds("b"),
  };
}

/** Asserted by both runners, so a case cannot be dropped silently. */
export const parityCaseNames: string[] = [
  "repository: a list under destination A returns only A rows",
  "repository: another destination's id is not found, like a missing id",
  "repository: a tide ingest write stays in its destination",
  "repository: a superseded tide write leaves both tables unchanged",
  "repository: a same-key refresh clears a seeded failure",
  "repository: an equal replay preserves a seeded failure",
];

export const repositoryParityCases: {
  name: string;
  run(db: D1Like): Promise<void>;
}[] = [
  {
    name: "repository: a list under destination A returns only A rows",
    async run(db) {
      const { a } = await setup(db);
      const rows = await a.places.list();
      check(rows.length === 1, "expected one place, got " + rows.length);
      check(rows[0]?.source === "seed-a", "a cross-destination row leaked");
      const same = await a.places.bySlug("praia");
      check(same?.id === "p-a", "the shared slug resolved to the wrong tenant");
    },
  },
  {
    name: "repository: another destination's id is not found, like a missing id",
    async run(db) {
      const { a, ids } = await setup(db);
      check(
        (await a.places.byId(ids.place)) === null,
        "a B place id resolved under A",
      );
      check((await a.places.byId("p-none")) === null, "missing id found");
      check(
        (await a.media.forPlace(ids.place)).length === 0,
        "B media listed under A",
      );
    },
  },
  {
    name: "repository: a tide ingest write stays in its destination",
    async run(db) {
      const { a, b } = await setup(db);
      const stored = await a.tideIngest.storeSeries({
        stationId: "st",
        source: "prov",
        fetchedAt: AB_NOW + 1,
        attemptedAt: AB_NOW + 1,
        validFrom: AB_NOW + 1,
        validUntil: AB_NOW + 86_400_000,
        points: [{ at: AB_NOW + 1001, height_m: 1 }],
      });
      check(stored === "stored", "the first write was not stored");
      const status = await a.tideFetchStatus.bySource("prov");
      check(status?.status === "ok", "A's status is not ok after the write");
      const bStatus = await b.tideFetchStatus.bySource("prov");
      check(
        bStatus?.status === "failed" && bStatus.failureReason === "seed-b",
        "B's status changed",
      );
      check(
        (await b.tideObservations.window(AB_NOW, AB_NOW + 1000, 10)).length ===
          1,
        "B's tide rows changed",
      );
    },
  },
  {
    // Proves on workerd too that the status statement is gated on the series
    // statement actually writing (changes() inside a batch).
    name: "repository: a superseded tide write leaves both tables unchanged",
    async run(db) {
      const { a } = await setup(db);
      const newer = await a.tideIngest.storeSeries({
        stationId: "st",
        source: "prov",
        fetchedAt: AB_NOW + 10_000,
        attemptedAt: AB_NOW + 10_000,
        validFrom: AB_NOW + 10_000,
        validUntil: AB_NOW + 10_000 + 86_400_000,
        points: [{ at: AB_NOW + 11_000, height_m: 2 }],
      });
      check(newer === "stored", "the newer write was not stored");
      const seriesBefore = JSON.stringify(
        await a.tideObservations.window(1, 8.64e15, 100),
      );
      const statusBefore = JSON.stringify(await a.tideFetchStatus.list());
      // Older fetch, later successful attempt: superseded, and neither the
      // series nor the status may move.
      const late = await a.tideIngest.storeSeries({
        stationId: "st",
        source: "prov",
        fetchedAt: AB_NOW + 1,
        attemptedAt: AB_NOW + 20_000,
        validFrom: AB_NOW + 1,
        validUntil: AB_NOW + 1 + 86_400_000,
        points: [{ at: AB_NOW + 1001, height_m: 1 }],
      });
      check(late === "superseded", "the late write was not superseded");
      check(
        JSON.stringify(await a.tideObservations.window(1, 8.64e15, 100)) ===
          seriesBefore,
        "the superseded write changed tide_observations",
      );
      check(
        JSON.stringify(await a.tideFetchStatus.list()) === statusBefore,
        "the superseded write changed tide_fetch_status",
      );
    },
  },
  {
    // Same series key, newer fetch: the series DO UPDATE runs, so the status
    // statement runs too and its newer attempt clears the seeded failure.
    name: "repository: a same-key refresh clears a seeded failure",
    async run(db) {
      const { b } = await setup(db);
      const refreshed = await b.tideIngest.storeSeries({
        stationId: "st",
        source: "prov",
        fetchedAt: AB_NOW + 1,
        attemptedAt: AB_NOW + 1,
        validFrom: AB_NOW,
        validUntil: AB_NOW + 86_400_000,
        points: [{ at: AB_NOW + 1000, height_m: 1 }],
      });
      check(refreshed === "stored", "the same-key refresh was not stored");
      const status = await b.tideFetchStatus.bySource("prov");
      check(status !== null, "no status row after the refresh");
      check(status.status === "ok", "the seeded failure was not cleared");
      check(status.failureReason === null, "the failure reason survived");
      check(
        status.lastSuccessAt?.getTime() === AB_NOW + 1,
        "last_success_at is not the refresh attempt",
      );
    },
  },
  {
    // Equal fetched_at: the series statement changes nothing, so the status
    // statement is gated off and the seeded failure stays.
    name: "repository: an equal replay preserves a seeded failure",
    async run(db) {
      const { b } = await setup(db);
      const replayed = await b.tideIngest.storeSeries({
        stationId: "st",
        source: "prov",
        fetchedAt: AB_NOW,
        attemptedAt: AB_NOW + 1,
        validFrom: AB_NOW,
        validUntil: AB_NOW + 86_400_000,
        points: [{ at: AB_NOW + 1000, height_m: 1 }],
      });
      check(replayed === "superseded", "the equal replay was not superseded");
      const status = await b.tideFetchStatus.bySource("prov");
      check(status !== null, "the seeded status row disappeared");
      check(
        status.status === "failed" && status.failureReason === "seed-b",
        "the equal replay changed the seeded failure",
      );
      check(
        status.lastAttemptAt.getTime() === AB_NOW,
        "the equal replay moved last_attempt_at",
      );
    },
  },
];
