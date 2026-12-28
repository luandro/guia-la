// Plain async cases (no test-runner import) that run the repository against a
// D1-shaped handle: on the node:sqlite stand-in under Vitest and on workerd
// through tools/d1-parity. Each takes a fresh, empty database.
import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import {
  RequestMeter,
  createCostLedger,
  flushMeter,
  metered,
  readCost,
} from "./cost";
import { orm } from "./d1";
import { resolveDestination, unwrapDestinationId } from "./destination-id";
import { applyMigrations } from "./migrate";
import { placeWrites } from "./place-writes";
import { forDestination } from "./repository";
import type { D1Like } from "./repository";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function setup(db: D1Like) {
  await applyMigrations(db as never);
  const ab = await seedAB(db);
  // Wrangler applies migrations outside any Worker invocation; on the Vitest
  // stand-in, reset before the parity case body runs (workerd ignores this).
  (db as { resetInvocation?: () => void }).resetInvocation?.();
  return {
    ab,
    a: forDestination(db, ab.a),
    b: forDestination(db, ab.b),
    ids: abIds("b"),
  };
}

/** The 07-6a write calls' actor: a role, a grant id, a route pattern and an instant. */
const ACTOR = {
  role: "editor" as const,
  actorId: "r1",
  route: "PATCH /v1/admin/destinations/:slug/places/:placeId",
  at: new Date(AB_NOW),
};
const INPUT = {
  slug: "novo",
  categoryId: abIds("a").category,
  lat: 0,
  lng: 0,
  content: { en: { name: "n", summary: "s", machineTranslated: false } },
  source: "s",
  sourceUrl: "https://example.invalid/s",
  checkedAt: new Date(AB_NOW),
  license: "l",
};
/** Test-only: makes every audit insert fail, as a broken audit path would. */
const REFUSE =
  "CREATE TRIGGER refuse_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(ABORT, 'audit refused'); END";
/**
 * Test-only: every audit insert succeeds and writes no row (07-6a round 2).
 * The write's batch must then fail on its own and roll the mutation back.
 */
const SILENCE =
  "CREATE TRIGGER silence_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(IGNORE); END";

/** Raw reads for the assertions; the writes themselves go through the repository. */
interface Reads {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<unknown>;
      first<T>(): Promise<T | null>;
    };
  };
}
const reads = (db: D1Like) => db as unknown as Reads;
async function count(db: D1Like, from: string, ...values: unknown[]) {
  const row = await reads(db)
    .prepare("SELECT COUNT(*) AS n FROM " + from)
    .bind(...values)
    .first<{ n: number }>();
  return row?.n;
}
/** The message of an error or of what it wraps (a driver wraps the database's). */
const textOf = (error: unknown) => {
  const cause = (error as { cause?: unknown } | null)?.cause;
  return String(error) + " " + (cause === undefined ? "" : String(cause));
};
/** A returned row's version, read loosely so the case reads what was stored. */
const versionOf = (row: unknown) =>
  (row as { version?: unknown } | null)?.version;

/** Asserted by both runners, so a case cannot be dropped silently. */
export const parityCaseNames: string[] = [
  "repository: a list under destination A returns only A rows",
  "repository: another destination's id is not found, like a missing id",
  "repository: create writes a draft at version 1 and exactly one audit row",
  "repository: a failing audit insert rolls back the create and the update",
  "repository: a write whose audit row is not written is rolled back",
  "repository: a stale, missing or identical update writes nothing",
  "repository: of two updates with the same version exactly one wins",
  "repository: a published-place PATCH cannot win a race with future provenance",
  "repository: a locale change after the place read prevents a published-place PATCH",
  "repository: drafts page in id order and never skip or repeat a row",
  "repository: a non-audited writer's advance is stale, never a fault",
  "repository: a historical audit row naming the new version does not stand in",
  "repository: a tide ingest write stays in its destination",
  "repository: a superseded tide write leaves both tables unchanged",
  "repository: a same-key refresh clears a seeded failure",
  "repository: an equal replay preserves a seeded failure",
  "repository: the cost meter counts a mapped read and a batch write",
  "repository: raw() refuses a write and a quoted output name before D1 runs them",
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
    name: "repository: create writes a draft at version 1 and exactly one audit row",
    async run(db) {
      const { a, b } = await setup(db);
      const created = await a.places.create(INPUT, ACTOR);
      check(created.ok, "create was refused: " + JSON.stringify(created));
      check(
        created.row.status === "draft" && versionOf(created.row) === 1,
        "a new place is not a draft at version 1",
      );
      check(
        created.row.destinationId === abIds("a").destination,
        "the place was filed under another destination",
      );
      check(
        (await count(
          db,
          "places WHERE slug = 'novo' AND destination_id = ?",
          abIds("a").destination,
        )) === 1,
        "the place row was not written",
      );
      check(
        (await count(
          db,
          "content_audit WHERE entity_id = ? AND action = 'create'",
          created.row.id,
        )) === 1,
        "expected exactly one audit row for the create",
      );
      const again = await a.places.create(INPUT, ACTOR);
      check(
        again.ok === false && again.reason === "slug_taken",
        "a duplicate slug in the destination was not slug_taken",
      );
      // The other destination: the same slug, with its own category.
      const elsewhere = await b.places.create(
        { ...INPUT, categoryId: abIds("b").category },
        ACTOR,
      );
      check(elsewhere.ok, "the slug was not free in the other destination");
      const foreign = await a.places.create(
        { ...INPUT, slug: "outsider", categoryId: abIds("b").category },
        ACTOR,
      );
      check(
        foreign.ok === false && foreign.reason === "unknown_category",
        "a category of another destination was not unknown_category",
      );
      check(
        (await count(db, "places WHERE slug = 'outsider'")) === 0,
        "a refused place row was written",
      );
    },
  },
  {
    name: "repository: a failing audit insert rolls back the create and the update",
    async run(db) {
      const { a } = await setup(db);
      await reads(db).prepare(REFUSE).bind().run();
      let refused = 0;
      const writes = [
        () => a.places.create(INPUT, ACTOR),
        () => a.places.update(abIds("a").place, 1, { lat: 5 }, ACTOR),
      ];
      for (const write of writes) {
        try {
          await write();
        } catch (error) {
          check(
            /audit refused/i.test(textOf(error)),
            "the write failed for another reason: " + textOf(error),
          );
          refused++;
        }
      }
      check(
        refused === 2,
        "the audit trigger refused " + refused + " of 2 writes",
      );
      check(
        (await count(db, "places WHERE slug = 'novo'")) === 0,
        "the place outlived its failed audit",
      );
      check(
        (await count(
          db,
          "places WHERE id = ? AND version = 1 AND lat = 0",
          abIds("a").place,
        )) === 1,
        "the update outlived its failed audit",
      );
      check(
        (await count(db, "content_audit")) === 0,
        "an audit row outlived its failed batch",
      );
      // Control: without the trigger the same writes commit, audit rows included.
      await reads(db).prepare("DROP TRIGGER refuse_audit").bind().run();
      check((await writes[0]!()).ok, "control create failed");
      check((await writes[1]!()).ok, "control update failed");
      check(
        (await count(db, "content_audit")) === 2,
        "control: expected two audit rows",
      );
    },
  },
  {
    // 07-6a round 2. The audit insert succeeds as SQL and writes nothing:
    // the check after the batch could only report an already committed write,
    // so a last statement of the batch must fail and D1 roll the batch back.
    name: "repository: a write whose audit row is not written is rolled back",
    async run(db) {
      const { a } = await setup(db);
      await reads(db).prepare(SILENCE).bind().run();
      const writes = [
        () => a.places.create(INPUT, ACTOR),
        () => a.places.update(abIds("a").place, 1, { lat: 5 }, ACTOR),
      ];
      let refused = 0;
      for (const write of writes) {
        try {
          await write();
        } catch (error) {
          check(
            /malformed JSON/i.test(textOf(error)),
            "the write failed for another reason: " + textOf(error),
          );
          refused++;
        }
      }
      check(
        refused === 2,
        "the missing audit row refused " + refused + " of 2 writes",
      );
      check(
        (await count(db, "places WHERE slug = 'novo'")) === 0,
        "the place outlived its missing audit row",
      );
      check(
        (await count(
          db,
          "places WHERE id = ? AND version = 1 AND lat = 0",
          abIds("a").place,
        )) === 1,
        "the update outlived its missing audit row",
      );
      check(
        (await count(db, "content_audit")) === 0,
        "an audit row exists for a write that has none",
      );
      // Control: without the trigger the same writes commit, audit rows included.
      await reads(db).prepare("DROP TRIGGER silence_audit").bind().run();
      check((await writes[0]!()).ok, "control create failed");
      check((await writes[1]!()).ok, "control update failed");
      check(
        (await count(db, "content_audit")) === 2,
        "control: expected two audit rows",
      );
    },
  },
  {
    name: "repository: a stale, missing or identical update writes nothing",
    async run(db) {
      const { a } = await setup(db);
      const id = abIds("a").place;
      const results = [
        await a.places.update(id, 2, { lat: 5 }, ACTOR),
        await a.places.update("no-such-place", 1, { lat: 5 }, ACTOR),
        await a.places.update(abIds("b").place, 1, { lat: 5 }, ACTOR),
        await a.places.update(id, 1, { source: "seed-a", lat: 0 }, ACTOR),
      ];
      const why = JSON.stringify(results);
      check(
        results[0]?.ok === false && results[0].reason === "stale",
        "a stale version was not stale: " + why,
      );
      check(
        results[1]?.ok === false && results[1].reason === "not_found",
        "a missing id was not not_found: " + why,
      );
      check(
        results[2]?.ok === false && results[2].reason === "not_found",
        "another destination's id resolved: " + why,
      );
      const identical = results[3];
      check(
        identical?.ok === true &&
          identical.changed.length === 0 &&
          versionOf(identical.row) === 1,
        "an identical patch changed something: " + why,
      );
      check(
        (await count(db, "content_audit")) === 0,
        "an audit row was written for an update that changed nothing",
      );
      check(
        (await count(
          db,
          "places WHERE id = ? AND version = 1 AND lat = 0",
          id,
        )) === 1,
        "a refused or identical update changed the row",
      );
    },
  },
  {
    name: "repository: of two updates with the same version exactly one wins",
    async run(db) {
      const { a } = await setup(db);
      const id = abIds("a").place;
      const both = await Promise.all([
        a.places.update(id, 1, { lat: 5 }, ACTOR),
        a.places.update(id, 1, { lat: 6 }, ACTOR),
      ]);
      const won = both.filter((r) => r.ok === true);
      const lost = both.filter((r) => r.ok === false && r.reason === "stale");
      check(
        won.length === 1 && lost.length === 1,
        "expected one winner and one stale loser: " + JSON.stringify(both),
      );
      check(
        versionOf(won[0]?.row) === 2,
        "the winner did not bump the version",
      );
      check(
        (await count(
          db,
          "content_audit WHERE entity_id = ? AND action = 'update'",
          id,
        )) === 1,
        "expected exactly one audit row for the race",
      );
    },
  },
  {
    name: "repository: a published-place PATCH cannot win a race with future provenance",
    async run(db) {
      const { a } = await setup(db);
      const id = abIds("a").place;
      const owner = unwrapDestinationId(
        (await resolveDestination(db, "cotijuba"))!,
        db,
      );
      const earlier = new Date(AB_NOW - 1000);
      const future = new Date(AB_NOW + 1000);
      // Promise.withResolvers is ES2024; the parity tsconfig targets an older lib.
      const deferred = () => {
        let resolve!: () => void;
        const promise = new Promise<void>((r) => (resolve = r));
        return { promise, resolve };
      };
      const competingRead = deferred();
      const patchFinished = deferred();
      const competitor = placeWrites(orm(db), owner, async (placeId) => {
        const row = await a.places.byId(placeId);
        competingRead.resolve();
        await patchFinished.promise;
        return row;
      });

      // Both edits use version 1. Let the ineligible PATCH attempt its
      // mutation first while the competing provenance edit holds its read.
      const competing = competitor.update(id, 1, { checkedAt: earlier }, ACTOR);
      const patch = competingRead.promise
        .then(() => a.places.update(id, 1, { checkedAt: future }, ACTOR))
        .finally(() => patchFinished.resolve());
      const [patched, winner] = await Promise.all([patch, competing]);

      const stored = await a.places.byId(id);
      check(
        stored !== null &&
          stored.status === "published" &&
          stored.checkedAt.getTime() <= AB_NOW,
        "the PATCH race committed future provenance on a published place",
      );
      check(!patched.ok, "the ineligible PATCH was accepted");
      check(winner.ok, "the eligible edit lost the race");
      check(
        stored.version === 2 &&
          stored.checkedAt.getTime() === earlier.getTime(),
        "the stored row does not match the sole eligible edit",
      );
      check(
        (await count(
          db,
          "content_audit WHERE entity_id = ? AND action = 'update'",
          id,
        )) === 1,
        "expected exactly one audit row for the eligible edit",
      );
    },
  },
  {
    name: "repository: a locale change after the place read prevents a published-place PATCH",
    async run(db) {
      const { a } = await setup(db);
      const id = abIds("a").place;
      const owner = unwrapDestinationId(
        (await resolveDestination(db, "cotijuba"))!,
        db,
      );
      const before = await a.places.byId(id);
      check(
        before !== null &&
          before.status === "published" &&
          before.version === 1 &&
          before.content.en?.machineTranslated === false &&
          before.checkedAt.getTime() <= AB_NOW,
        "the starting place is not eligible for the PATCH",
      );
      const auditBefore = await count(
        db,
        "content_audit WHERE entity_id = ?",
        id,
      );
      let injected = false;
      const writes = placeWrites(orm(db), owner, async (placeId) => {
        const row = await a.places.byId(placeId);
        await reads(db)
          .prepare(
            "UPDATE destinations SET locales = ?, default_locale = ? WHERE id = ?",
          )
          .bind(JSON.stringify(["en", "fr"]), "fr", owner)
          .run();
        injected = true;
        return row;
      });
      const result = await writes.update(id, 1, { lat: 5 }, ACTOR);
      const after = await a.places.byId(id);
      check(injected, "the locale change did not run after the place read");
      check(!result.ok && result.reason === "ineligible", "PATCH was accepted");
      check(
        JSON.stringify(after) === JSON.stringify(before),
        "the ineligible PATCH changed the place",
      );
      check(
        (await count(db, "content_audit WHERE entity_id = ?", id)) ===
          auditBefore,
        "the ineligible PATCH changed the audit log",
      );
    },
  },
  {
    // 07-6a round 2. The admin draft list pages in id order, by cursor.
    name: "repository: drafts page in id order and never skip or repeat a row",
    async run(db) {
      const { a } = await setup(db);
      const draft = (n: number) =>
        a.places.create(
          {
            ...INPUT,
            slug: "r" + n,
            content: {
              en: {
                name: "seed-a " + n,
                summary: "s",
                machineTranslated: false,
              },
            },
          },
          ACTOR,
        );
      // Written out of id order (ids are random): read in id order regardless.
      const made: string[] = [];
      for (const n of [3, 1, 2]) {
        const created = await draft(n);
        check(created.ok, "draft " + n + " was refused");
        made.push(created.ok ? created.row.id : "");
      }
      const first = await a.places.drafts({ limit: 2 });
      check(
        first.rows.length === 2 && first.more === true,
        "the first page is not two rows with more to follow",
      );
      const before = first.rows.map((row) => row.id);
      check(before[0]! < before[1]!, "the page is not in id order");
      // Written between the two pages: read once where its id sorts.
      const between = await draft(4);
      check(between.ok, "draft 4 was refused");
      const second = await a.places.drafts({ limit: 2, after: before[1] });
      check(second.more === false, "a third page is claimed");
      const after = second.rows.map((row) => row.id);
      check(
        after.every((id) => id > before[1]!),
        "a row at or before the cursor was read again",
      );
      check(new Set(after).size === after.length, "a row was repeated");
      // Every draft written before the walk is on exactly one of the two pages.
      for (const id of made) {
        check(
          before.includes(id) !== after.includes(id),
          "a draft is not on exactly one page: " + id,
        );
      }
      // The one written in between is on the second page exactly when its id
      // sorts after the cursor; before it, it is no part of this walk.
      if (between.ok) {
        check(
          after.includes(between.row.id) === between.row.id > before[1]!,
          "the draft written between the pages is misplaced",
        );
      }
      // The fixture's own place is published, and so on no draft page.
      check(
        !before.includes(abIds("a").place) && !after.includes(abIds("a").place),
        "a published place is on a draft page",
      );
    },
  },
  {
    // 07-6a round 3. A writer that advances the place without auditing it
    // (a future importer) must leave the lost PATCH stale, not fault it: the
    // guard belongs to THIS batch's write token, not to the version alone.
    name: "repository: a non-audited writer's advance is stale, never a fault",
    async run(db) {
      const { a } = await setup(db);
      const id = abIds("a").place;
      const owner = unwrapDestinationId(
        (await resolveDestination(db, "cotijuba"))!,
        db,
      );
      const read = a.places.byId;
      let raced = false;
      const writes = placeWrites(orm(db), owner, async (placeId) => {
        const row = await read(placeId);
        if (!raced) {
          raced = true;
          await reads(db)
            .prepare("UPDATE places SET version = version + 1 WHERE id = ?")
            .bind(id)
            .run();
        }
        return row;
      });
      let result;
      try {
        result = await writes.update(id, 1, { lat: 5 }, ACTOR);
      } catch (error) {
        throw new Error(
          "the lost race was a fault, not stale: " + textOf(error),
        );
      }
      check(
        result.ok === false && result.reason === "stale",
        "a version advanced under the write was not stale: " +
          JSON.stringify(result),
      );
      check(
        (await count(
          db,
          "places WHERE id = ? AND version = 2 AND lat = 0",
          id,
        )) === 1,
        "the lost write touched the importer's row",
      );
      check(
        (await count(db, "content_audit WHERE entity_id = ?", id)) === 0,
        "the lost write left an audit row",
      );
    },
  },
  {
    // 07-6a round 3. A historical audit row already naming the new version
    // must not satisfy the guard when this batch's own audit insert is
    // suppressed: the batch has to roll back.
    name: "repository: a historical audit row naming the new version does not stand in",
    async run(db) {
      const { a } = await setup(db);
      const id = abIds("a").place;
      await reads(db)
        .prepare(
          "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at, route, before_summary, after_summary) VALUES (?, 'seed-a', 'https://example.invalid/legacy', ?, 'redacted', 'place', ?, 'update', ?, 'PATCH /v1/legacy', 'old', '{\"version\":2}')",
        )
        .bind(abIds("a").destination, AB_NOW, id, AB_NOW)
        .run();
      await reads(db).prepare(SILENCE).bind().run();
      let refused = 0;
      try {
        await a.places.update(id, 1, { lat: 5 }, ACTOR);
      } catch (error) {
        check(
          /malformed JSON/i.test(textOf(error)),
          "the write failed for another reason: " + textOf(error),
        );
        refused++;
      }
      check(
        refused === 1,
        "the suppressed audit insert was accepted because a historical row named the version",
      );
      check(
        (await count(
          db,
          "places WHERE id = ? AND version = 1 AND lat = 0",
          id,
        )) === 1,
        "the update outlived its suppressed audit row",
      );
      check(
        (await count(db, "content_audit WHERE entity_id = ?", id)) === 1,
        "the historical audit row did not survive",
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
  {
    // 07-12. On workerd this proves the meter's raw() -> all() mapping (a
    // mapped select) and its batch accounting (an audited write), which the
    // stand-in cannot show exactly.
    name: "repository: the cost meter counts a mapped read and a batch write",
    async run(db) {
      const { ab } = await setup(db);
      const ledger = createCostLedger();
      const meter = new RequestMeter();
      const a = forDestination(db, ab.a, { meter, ledger });
      await a.places.list();
      const created = await a.places.create(INPUT, ACTOR);
      check(created.ok, "the metered create was refused");
      flushMeter(
        ledger,
        meter,
        "GET /v1/destinations/:slug/places",
        new Date(AB_NOW),
        new Date(AB_NOW),
      );
      const rows = readCost(ledger, "d-a", {
        from: "2026-12-06",
        to: "2026-12-06",
      });
      check(rows.length === 1, "expected one ledger row, got " + rows.length);
      const row = rows[0]!;
      check(row.requests === 1, "expected one request, got " + row.requests);
      check(
        row.queries >= 2,
        "expected at least two queries, got " + row.queries,
      );
      check(row.rowsRead >= 1, "expected a row read, got " + row.rowsRead);
      check(
        row.rowsWritten >= 2,
        "expected the place and its audit row, got " + row.rowsWritten,
      );
    },
  },
  {
    // 07-12 round 9. D1 keeps SQLite's double-quoted-string fallback (DQS):
    // a double-quoted name that matches no column is a string literal named
    // with its quotes, so a quoted-looking alias can collapse with it after a
    // write committed. raw() refuses every write by name and every output
    // name that begins with a double quote, on workerd and on the stand-in.
    name: "repository: raw() refuses a write and a quoted output name before D1 runs them",
    async run(db) {
      const { ab } = await setup(db);
      await reads(db)
        .prepare('CREATE TABLE "dqs" ("id" INTEGER PRIMARY KEY, "x" TEXT)')
        .bind()
        .run();
      await reads(db).prepare(`INSERT INTO "dqs" VALUES (5, 'X')`).bind().run();
      const handle = metered(
        db,
        unwrapDestinationId(ab.a, db),
        new RequestMeter(),
      );
      const raw = (sql: string) =>
        (
          handle.prepare(sql) as unknown as {
            raw(): Promise<unknown[]>;
          }
        ).raw();
      const refused = async (sql: string, why: RegExp) => {
        let error: unknown = null;
        try {
          await raw(sql);
        } catch (e) {
          error = e;
        }
        check(error !== null, "not refused: " + sql);
        check(
          why.test(textOf(error)),
          "refused for another reason: " + textOf(error),
        );
      };
      // The form from the review: at HEAD the guard accepted it, D1 committed
      // the update, and only then did the runtime check refuse the row.
      await refused(
        `UPDATE "dqs" SET "x" = 'Y' RETURNING "nosuch", "id" AS """nosuch"""`,
        /writes go through batch/,
      );
      const row = await reads(db)
        .prepare('SELECT "x" FROM "dqs" WHERE "id" = 5')
        .bind()
        .first<{ x: string }>();
      check(row?.x === "X", "the refused update committed: " + row?.x);
      // The same quoted-name collision without a write.
      await refused(
        `SELECT "nosuch", "id" AS """nosuch""" FROM "dqs"`,
        /double quote/,
      );
    },
  },
];
