// Shared D1 case set. Plain async functions: no test-runner import, no
// relative import, and only erasable TypeScript syntax, so the root Vitest 5
// project (against the node:sqlite stand-in) and tools/d1-parity (against
// real workerd D1 through miniflare, run by node) execute the SAME code.
// A case takes a fresh, empty D1-shaped handle and throws when D1 behaves
// differently from what the case states.

import { splitStatements } from "../sql-split.ts";

/** The parity case splits migrations with the same function as packages/db. */
export { splitStatements as splitMigrationSql };

export interface D1MetaLike {
  changes: number;
  rows_read: number;
}

export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first(column?: string): Promise<unknown>;
  all(): Promise<{ results: unknown[]; meta: D1MetaLike }>;
  run(): Promise<{ results: unknown[]; meta: D1MetaLike }>;
}

export interface D1Like {
  prepare(sql: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<unknown[]>;
  exec(sql: string): Promise<unknown>;
}

export interface D1Case {
  name: string;
  run(db: D1Like): Promise<void>;
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function rejects(
  work: () => Promise<unknown>,
  pattern: RegExp,
  what: string,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : "";
    check(
      pattern.test(text) || pattern.test(cause),
      what + ": rejected with an unexpected message: " + text + " " + cause,
    );
    return;
  }
  throw new Error(what + ": expected a rejection, but it succeeded");
}

async function count(db: D1Like, table: string): Promise<number> {
  const row = (await db
    .prepare("SELECT COUNT(*) AS n FROM " + table)
    .first()) as { n: number };
  return row.n;
}

/**
 * Applies drizzle/*.sql to a fresh database, like applyMigrations: each
 * statement prepared on its own, one batch per file (a single D1 query).
 */
async function applyGeneratedMigrations(db: D1Like): Promise<void> {
  const fs = await import("node:fs/promises");
  const dir = new URL("../../../db/drizzle/", import.meta.url);
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql"));
  files.sort();
  for (const f of files) {
    const text = await fs.readFile(new URL(f, dir), "utf8");
    await db.batch(splitStatements(text).map((s) => db.prepare(s)));
  }
}

/** True once the generated schema gives places a version column (0002). */
async function hasVersion(db: D1Like): Promise<boolean> {
  try {
    await db.prepare("SELECT version FROM places WHERE 0").all();
    return true;
  } catch {
    return false;
  }
}

const NO_VERSION =
  "places has no version column: migration 0002 is not applied";

/** One destination, a category and one place "p" at version 1, on the generated schema. */
async function seedOnePlace(db: D1Like): Promise<void> {
  await applyGeneratedMigrations(db);
  const ins = (sql: string) => db.prepare(sql).run();
  await ins(
    "INSERT INTO destinations (id, slug, name, default_locale, locales, time_zone) VALUES ('a', 'a', 'A', 'pt-BR', '[\"pt-BR\"]', 'America/Belem')",
  );
  await ins(
    "INSERT INTO categories (id, destination_id, label) VALUES ('beach', 'a', '{}')",
  );
  await ins(
    "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('p', 'a', 'p', 'beach', 0, 0, '{}', 's', 'https://u.invalid', 1, 'CC0')",
  );
}

/**
 * The three statements of a place write (07-6a), as the repository sends them.
 * The mutation is guarded by destination, id and version, and matches nothing
 * when the row already holds the value; the audit row is selected from the row
 * at its new version and only when the statement before it changed one row,
 * and copies no value of the place (round 2: the marker and the write's
 * instant); the guard then fails where the place is at its new version and no
 * audit row names that version.
 */
const PLACE_UPDATE =
  "UPDATE places SET source = ?, version = version + 1 WHERE destination_id = ? AND id = ? AND version = ? AND source IS NOT ? RETURNING id";
const PLACE_AUDIT =
  "INSERT INTO content_audit (id, destination_id, source, source_url, checked_at, editor, actor_role, entity_type, entity_id, action, occurred_at, route, before_summary, after_summary) SELECT null, p.destination_id, 'redacted', 'https://redacted.invalid', 1, 'redacted', ?, 'place', p.id, 'update', 1, ?, ?, ? FROM places p WHERE p.destination_id = ? AND p.id = ? AND p.version = ? AND changes() = 1";
const PLACE_GUARD =
  "SELECT json_extract('a place write carried no audit row', '$') FROM places WHERE (places.destination_id = ? AND places.id = ? AND places.version = ? AND NOT EXISTS (SELECT 1 FROM content_audit WHERE content_audit.destination_id = ? AND content_audit.entity_type = ? AND content_audit.entity_id = ? AND json_valid(content_audit.after_summary) AND json_extract(content_audit.after_summary, '$.version') = ?))";

/** [mutation ... RETURNING, audit insert, guard]: `source` is set while the row is at `from`. */
function placeWrite(db: D1Like, source: string, from: number, to: number) {
  return [
    db.prepare(PLACE_UPDATE).bind(source, "a", "p", from, source),
    db
      .prepare(PLACE_AUDIT)
      .bind(
        "editor",
        "PATCH /v1/admin/places",
        '{"version":' + from + "}",
        '{"version":' + to + "}",
        "a",
        "p",
        to,
      ),
    db.prepare(PLACE_GUARD).bind("a", "p", to, "a", "place", "p", to),
  ];
}

/** What a batch reports for one statement. */
type StatementResult = { results: unknown[]; meta: D1MetaLike };
const versionOf = async (db: D1Like) =>
  (await db
    .prepare("SELECT version FROM places WHERE id = 'p'")
    .first("version")) as unknown;

/** The stored status of the one place. */
const statusOf = async (db: D1Like) =>
  (await db
    .prepare("SELECT status FROM places WHERE id = 'p'")
    .first("status")) as unknown;

/** A trigger that makes every audit insert succeed while writing no row. */
const SILENCE_AUDIT =
  "CREATE TRIGGER silence_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(IGNORE); END";

/**
 * The three statements of a publish transition (07-6b), as the repository
 * sends them: the status change with the batch token, the audit row selected
 * from the place at its new version only when the first statement changed a
 * row, and the guard that fails where the token is on the place but not in
 * the audit table.
 */
function publishWrite(db: D1Like, token: string) {
  return [
    db
      .prepare(
        "UPDATE places SET status = 'published', version = version + 1, write_token = ? WHERE destination_id = 'a' AND id = 'p' AND version = 1 AND status = 'draft' RETURNING id",
      )
      .bind(token),
    db
      .prepare(
        "INSERT INTO content_audit (id, destination_id, source, source_url, checked_at, editor, actor_role, entity_type, entity_id, action, occurred_at, route, before_summary, after_summary, write_token) SELECT null, p.destination_id, 'redacted', 'https://redacted.invalid', 1, 'redacted', 'editor', 'place', p.id, 'publish', 1, 'POST /v1/admin/places', '{\"version\":1,\"status\":\"draft\"}', '{\"version\":2,\"status\":\"published\",\"changed\":[\"status\"]}', ? FROM places p WHERE p.destination_id = 'a' AND p.id = 'p' AND p.version = 2 AND changes() = 1",
      )
      .bind(token),
    db
      .prepare(
        "SELECT json_extract('a place write carried no audit row', '$') FROM places WHERE places.destination_id = 'a' AND places.id = 'p' AND places.version = 2 AND places.write_token = ? AND NOT EXISTS (SELECT 1 FROM content_audit WHERE content_audit.write_token = ? AND content_audit.destination_id = 'a' AND content_audit.entity_type = 'place' AND content_audit.entity_id = 'p')",
      )
      .bind(token, token),
  ];
}

/** The three statements of a media registration (07-6b), as the repository sends them. */
function mediaWrite(db: D1Like, token: string, id: string) {
  return [
    db
      .prepare(
        "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, source, source_url, checked_at, license, status) VALUES (?, 'a', 'p', 'k', 'attribution', 'rights', '{}', 's', 'https://u.invalid', 1, 'CC0', 'draft') RETURNING id",
      )
      .bind(id),
    db
      .prepare(
        "INSERT INTO content_audit (id, destination_id, source, source_url, checked_at, editor, actor_role, entity_type, entity_id, action, occurred_at, route, before_summary, after_summary, write_token) SELECT null, m.destination_id, 'redacted', 'https://redacted.invalid', 1, 'redacted', 'editor', 'media', m.id, 'create', 1, 'POST /v1/admin/places', null, '{\"status\":\"draft\"}', ? FROM media m WHERE m.destination_id = 'a' AND m.id = ? AND changes() = 1",
      )
      .bind(token, id),
    db
      .prepare(
        "SELECT json_extract('a media write carried no audit row', '$') FROM media WHERE media.destination_id = 'a' AND media.id = ? AND NOT EXISTS (SELECT 1 FROM content_audit WHERE content_audit.write_token = ? AND content_audit.entity_type = 'media' AND content_audit.entity_id = ?)",
      )
      .bind(id, token, id),
  ];
}

/** Asserted by both runners, so a case cannot be dropped silently. */
export const expectedD1CaseNames: string[] = [
  "a failing DDL batch leaves no tables",
  "batch rolls back atomically",
  "foreign keys are enforced",
  "bound-parameter arity mismatch is an error",
  "transaction text is rejected",
  "meta.changes is 0 for an update matching no rows",
  "run() equals all()",
  "an empty batch is rejected",
  "exec creates every statement written on one line",
  "generated migrations enforce tenancy and provenance",
  "changes() after UPDATE ... RETURNING inside a batch gates the audit insert",
  "zero-row update writes no audit",
  "failing audit insert rolls back the batch",
  "a publish transition audits in its batch, and its guard rolls back",
  "a media write audits in its batch, and its guard rolls back",
];

export const d1Cases: D1Case[] = [
  {
    name: "a failing DDL batch leaves no tables",
    async run(db) {
      await rejects(
        () =>
          db.batch([
            db.prepare("CREATE TABLE a (x)"),
            db.prepare("CREATE TABLE b (x)"),
            db.prepare("CREATE TABLE a (y)"),
          ]),
        /already exists/i,
        "batch with a duplicate CREATE TABLE",
      );
      check(
        (await tables(db)).length === 0,
        "tables left behind: " + (await tables(db)).join(","),
      );
    },
  },
  {
    name: "batch rolls back atomically",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
      await db.prepare("INSERT INTO t (id, v) VALUES (1, 'a')").run();
      // Control: a batch of valid statements commits, so the failure below is
      // about the duplicate key and nothing else.
      try {
        await db.batch([
          db.prepare("INSERT INTO t (id, v) VALUES (2, 'b')"),
          db.prepare("INSERT INTO t (id, v) VALUES (3, 'c')"),
        ]);
      } catch (error) {
        throw new Error(
          "control batch of valid statements failed: " + String(error),
        );
      }
      check((await count(db, "t")) === 3, "control batch: three rows stored");
      await rejects(
        () =>
          db.batch([
            db.prepare("INSERT INTO t (id, v) VALUES (4, 'd')"),
            db.prepare("INSERT INTO t (id, v) VALUES (1, 'dup')"),
          ]),
        /UNIQUE constraint failed/i,
        "batch with a duplicate key",
      );
      check(
        (await db.prepare("SELECT v FROM t WHERE id = 1").first("v")) === "a",
        "the original row must survive the failed batch with its value",
      );
      check(
        (await count(db, "t")) === 3,
        "the first statement of a failed batch must be rolled back",
      );
    },
  },
  {
    name: "foreign keys are enforced",
    async run(db) {
      await db.exec(
        "CREATE TABLE parent (id INTEGER PRIMARY KEY);" +
          "CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent(id));",
      );
      await rejects(
        () =>
          db.prepare("INSERT INTO child (id, parent_id) VALUES (1, 99)").run(),
        /FOREIGN KEY/i,
        "child row with no parent",
      );
      check((await count(db, "child")) === 0, "no child row may be stored");
    },
  },
  {
    name: "bound-parameter arity mismatch is an error",
    async run(db) {
      await db.exec("CREATE TABLE t (a TEXT, b TEXT)");
      // Control: the right number of values works, so the rejections below
      // are about arity and nothing else.
      await db
        .prepare("INSERT INTO t (a, b) VALUES (?, ?)")
        .bind("x", "y")
        .run();
      check((await count(db, "t")) === 1, "valid bind control: one row");
      await rejects(
        () => db.prepare("INSERT INTO t (a, b) VALUES (?, ?)").bind("x").run(),
        /parameter bindings|bound param/i,
        "two placeholders, one value",
      );
      await rejects(
        () =>
          db
            .prepare("INSERT INTO t (a, b) VALUES (?, ?)")
            .bind("x", "y", "z")
            .run(),
        /parameter bindings|bound param/i,
        "two placeholders, three values",
      );
      check((await count(db, "t")) === 1, "only the control row may be stored");
    },
  },
  {
    name: "transaction text is rejected",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY)");
      for (const text of [
        "BEGIN TRANSACTION",
        "BEGIN",
        "COMMIT",
        "ROLLBACK",
        "SAVEPOINT s1",
        "RELEASE s1",
      ]) {
        await rejects(
          () => db.prepare(text).run(),
          /transaction|SAVEPOINT/i,
          "prepare(" + text + ")",
        );
      }
      await rejects(
        () => db.exec("BEGIN; COMMIT;"),
        /transaction|SAVEPOINT/i,
        "exec(BEGIN; COMMIT)",
      );
      await rejects(
        () => db.exec("SAVEPOINT s1; RELEASE s1;"),
        /transaction|SAVEPOINT/i,
        "exec(SAVEPOINT s1; RELEASE s1)",
      );
    },
  },
  {
    name: "meta.changes is 0 for an update matching no rows",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
      await db.prepare("INSERT INTO t (id, v) VALUES (1, 'a')").run();
      const miss = await db
        .prepare("UPDATE t SET v = 'z' WHERE id = ?")
        .bind(999)
        .run();
      check(
        miss.meta.changes === 0,
        "changes for a miss: " + miss.meta.changes,
      );
      const hit = await db
        .prepare("UPDATE t SET v = 'z' WHERE id = ?")
        .bind(1)
        .run();
      check(hit.meta.changes === 1, "changes for a hit: " + hit.meta.changes);
    },
  },
  {
    name: "run() equals all()",
    // The stand-in defines run() as all(), so on it this case is close to
    // tautological. The parity run against workerd is the real check.
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
      await db.prepare("INSERT INTO t (id, v) VALUES (1, 'a'), (2, 'b')").run();
      const a = await db.prepare("SELECT id, v FROM t ORDER BY id").all();
      const r = await db.prepare("SELECT id, v FROM t ORDER BY id").run();
      check(
        JSON.stringify(a.results) === JSON.stringify(r.results),
        "run() and all() results differ",
      );
      check(a.results.length === 2, "expected two rows");
      check(
        a.meta.changes === r.meta.changes &&
          a.meta.rows_read === r.meta.rows_read,
        "run() and all() meta differ",
      );
    },
  },
  {
    name: "an empty batch is rejected",
    async run(db) {
      await rejects(
        () => db.batch([]),
        /No SQL statements detected/i,
        "batch([])",
      );
    },
  },
  {
    name: "exec creates every statement written on one line",
    async run(db) {
      await db.exec("CREATE TABLE a (x); CREATE TABLE b (y);");
      check((await tables(db)).join(",") === "a,b", "tables after exec");
    },
  },
  {
    name: "generated migrations enforce tenancy and provenance",
    // Reads drizzle/*.sql and splits it with the shared splitter (the same
    // function packages/db uses); one prepared statement each in a batch, because
    // workerd exec() rejects multi-line statements.
    async run(db) {
      await applyGeneratedMigrations(db);
      const ins = (sql: string) => db.prepare(sql).run();
      await ins(
        "INSERT INTO destinations (id, slug, name, default_locale, locales, time_zone) VALUES ('a', 'a', 'A', 'pt-BR', '[\"pt-BR\"]', 'America/Belem'), ('b', 'b', 'B', 'pt-BR', '[\"pt-BR\"]', 'America/Belem')",
      );
      await ins(
        "INSERT INTO categories (id, destination_id, label) VALUES ('beach', 'a', '{}'), ('beach', 'b', '{}')",
      );
      const place = (id: string, dest: string, slug: string, license: string) =>
        "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('" +
        id +
        "', '" +
        dest +
        "', '" +
        slug +
        "', 'beach', 0, 0, '{}', 's', 'https://u.invalid', 1, " +
        license +
        ")";
      await ins(place("p1", "a", "x", "'CC0'"));
      await ins(place("p2", "b", "x", "'CC0'"));
      await rejects(
        () => ins(place("p3", "a", "x", "'CC0'")),
        /UNIQUE/i,
        "duplicate slug in one destination",
      );
      await rejects(
        () => ins(place("p4", "a", "y", "NULL")),
        /NOT NULL/i,
        "place without license",
      );
      await rejects(
        () =>
          ins(
            "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, source, source_url, checked_at, license) VALUES ('m', 'b', 'p1', 'k', 'a', 'n', '{}', 's', 'https://u.invalid', 1, 'CC0')",
          ),
        /FOREIGN KEY/i,
        "media pointing at another destination's place",
      );
      check((await count(db, "places")) === 2, "only the two valid places");
      // 0002: every place has a version, 1 to begin with, and never below 1.
      check(await hasVersion(db), NO_VERSION);
      check(
        (await db
          .prepare("SELECT version FROM places WHERE id = 'p1'")
          .first("version")) === 1,
        "a place does not start at version 1",
      );
      await rejects(
        () => db.prepare("UPDATE places SET version = 0 WHERE id = 'p1'").run(),
        /CHECK/i,
        "a version below 1",
      );
      const prov = "'s', 'https://u.invalid', 1, 'CC0'";
      await rejects(
        () =>
          ins(
            "INSERT INTO boat_schedules (id, destination_id, route_from, route_to, operator, days_of_week, departures, valid_from, valid_until, source, source_url, checked_at, license) VALUES ('bs', 'a', 'A', 'B', 'O', 31, '[\"07:30\"]', '2026-12-20', '2026-01-05', " +
              prov +
              ")",
          ),
        /CHECK/i,
        "boat schedule ending before it starts",
      );
      await rejects(
        () =>
          ins(
            "INSERT INTO local_services (id, destination_id, slug, place_id, content, contact_consent, publish_contact, status, source, source_url, checked_at, license) VALUES ('ls', 'a', 's', 'p1', '{}', 0, 1, 'published', " +
              prov +
              ")",
          ),
        /CHECK/i,
        "contact shown without consent",
      );
      await ins(
        "INSERT INTO local_services (id, destination_id, slug, place_id, content, contact_consent, publish_contact, status, source, source_url, checked_at, license) VALUES ('ls2', 'a', 's2', 'p1', '{}', 1, 0, 'published', " +
          prov +
          ")",
      );
    },
  },
  {
    // The 07-6a write path rests on this: inside one batch, the audit insert
    // sees how many rows the UPDATE ... RETURNING before it changed.
    name: "changes() after UPDATE ... RETURNING inside a batch gates the audit insert",
    async run(db) {
      await seedOnePlace(db);
      check(await hasVersion(db), NO_VERSION);
      const [updated, audit] = (await db.batch(
        placeWrite(db, "new", 1, 2),
      )) as [StatementResult, StatementResult];
      check(
        updated.results.length === 1,
        "the update did not return the changed row",
      );
      check(
        updated.meta.changes === 1,
        "meta.changes after the update: " + updated.meta.changes,
      );
      check(
        audit.meta.changes === 1,
        "the audit insert did not see changes() = 1: " + audit.meta.changes,
      );
      check(
        (await count(db, "content_audit")) === 1,
        "no audit row was written for a changed row",
      );
      check((await versionOf(db)) === 2, "the version was not bumped");
    },
  },
  {
    name: "zero-row update writes no audit",
    async run(db) {
      await seedOnePlace(db);
      check(await hasVersion(db), NO_VERSION);
      // A real write first, so the last statement before the next batch changed a row.
      await db.batch(placeWrite(db, "new", 1, 2));
      // A stale version: the update matches nothing.
      const [stale, staleAudit] = (await db.batch(
        placeWrite(db, "newer", 1, 3),
      )) as [StatementResult, StatementResult];
      // An identical patch at the current version matches nothing either.
      const [same, sameAudit] = (await db.batch(
        placeWrite(db, "new", 2, 3),
      )) as [StatementResult, StatementResult];
      check(
        stale.results.length === 0 && stale.meta.changes === 0,
        "a stale update changed a row",
      );
      check(
        same.results.length === 0 && same.meta.changes === 0,
        "an identical patch changed a row",
      );
      check(
        staleAudit.meta.changes === 0 && sameAudit.meta.changes === 0,
        "an audit statement reported a write",
      );
      check(
        (await count(db, "content_audit")) === 1,
        "an audit row was written for an update that changed nothing",
      );
      check(
        (await versionOf(db)) === 2,
        "the version was bumped by a zero-row update",
      );
    },
  },
  {
    name: "failing audit insert rolls back the batch",
    async run(db) {
      await seedOnePlace(db);
      check(await hasVersion(db), NO_VERSION);
      // One line: workerd's exec() splits its input on newlines.
      await db.exec(
        "CREATE TRIGGER refuse_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(ABORT, 'audit refused'); END",
      );
      await rejects(
        () => db.batch(placeWrite(db, "new", 1, 2)),
        /audit refused/i,
        "a batch whose audit insert aborts",
      );
      const source = (await db
        .prepare("SELECT source FROM places WHERE id = 'p'")
        .first("source")) as unknown;
      check(source === "s", "the update outlived its failed audit");
      check(
        (await versionOf(db)) === 1,
        "the version outlived its failed audit",
      );
      check(
        (await count(db, "content_audit")) === 0,
        "an audit row outlived its failed batch",
      );
      // Control: without the trigger the same batch commits both statements.
      await db.exec("DROP TRIGGER refuse_audit");
      await db.batch(placeWrite(db, "new", 1, 2));
      check((await versionOf(db)) === 2, "control: the version was not bumped");
      check(
        (await count(db, "content_audit")) === 1,
        "control: no audit row for the committed write",
      );
    },
  },
  {
    name: "a publish transition audits in its batch, and its guard rolls back",
    async run(db) {
      await seedOnePlace(db);
      check(await hasVersion(db), NO_VERSION);
      // A suppressed audit row fails the batch: the guard reads JSON out of text.
      await db.exec(SILENCE_AUDIT);
      await rejects(
        () => db.batch(publishWrite(db, "tok-pub")),
        /malformed JSON/i,
        "a publish whose audit insert is silenced",
      );
      check(
        (await statusOf(db)) === "draft",
        "the publish outlived its missing audit",
      );
      check(
        (await versionOf(db)) === 1,
        "the version outlived its missing audit",
      );
      check(
        (await count(db, "content_audit")) === 0,
        "an audit row was written",
      );
      // Control: without the trigger the same batch commits both.
      await db.exec("DROP TRIGGER silence_audit");
      await db.batch(publishWrite(db, "tok-pub"));
      check((await statusOf(db)) === "published", "the publish did not land");
      check((await versionOf(db)) === 2, "the version was not bumped");
      const action = await db
        .prepare("SELECT action FROM content_audit WHERE write_token = ?")
        .bind("tok-pub")
        .first("action");
      check(action === "publish", "audit action: " + action);
    },
  },
  {
    name: "a media write audits in its batch, and its guard rolls back",
    async run(db) {
      await seedOnePlace(db);
      await db.exec(SILENCE_AUDIT);
      await rejects(
        () => db.batch(mediaWrite(db, "tok-med", "m1")),
        /malformed JSON/i,
        "a media write whose audit insert is silenced",
      );
      check(
        (await count(db, "media")) === 0,
        "the media row outlived its missing audit",
      );
      await db.exec("DROP TRIGGER silence_audit");
      await db.batch(mediaWrite(db, "tok-med", "m1"));
      check((await count(db, "media")) === 1, "the media row was not written");
      const action = await db
        .prepare("SELECT action FROM content_audit WHERE write_token = ?")
        .bind("tok-med")
        .first("action");
      check(action === "create", "audit action: " + action);
    },
  },
];

// Cases that need no database handle. Each is a self-contained function (no
// closure, no import) so the parity runner can also run it inside workerd and
// compare against the Node run.
export const runtimeCases: { name: string; run(): Promise<void> }[] = [
  {
    name: "21:30 on 31 Dec in America/Belem is that local day",
    async run() {
      // 21:30 at UTC-3 is 00:30 UTC on 1 Jan: the UTC date is the wrong day.
      const instant = new Date("2026-01-01T00:30:00Z");
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Belem",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(instant);
      const get = (type: string) => parts.find((p) => p.type === type)?.value;
      const day = get("year") + "-" + get("month") + "-" + get("day");
      if (day !== "2025-12-31") throw new Error("local day was " + day);
      if (get("hour") + ":" + get("minute") !== "21:30")
        throw new Error("local time wrong");
    },
  },
  {
    name: "boats: local wall time to UTC instant and local weekday in America/Belem",
    async run() {
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Belem",
        hourCycle: "h23",
        weekday: "long",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
      const read = (instant: Date) => {
        const g: Record<string, string> = {};
        for (const p of fmt.formatToParts(instant)) g[p.type] = p.value;
        return g;
      };
      // 21:30 local on 31 Dec is 00:30Z on 1 Jan (the schedule crossing).
      const crossing = read(new Date("2027-01-01T00:30:00Z"));
      if (
        crossing.year + "-" + crossing.month + "-" + crossing.day !==
        "2026-12-31"
      )
        throw new Error("crossing day was " + JSON.stringify(crossing));
      if (crossing.hour + ":" + crossing.minute !== "21:30")
        throw new Error("crossing time was " + JSON.stringify(crossing));
      // 02:30Z on a UTC Monday is still Sunday 23:30 locally.
      const late = read(new Date("2026-12-07T02:30:00Z"));
      if (late.weekday !== "Sunday" || late.day !== "06" || late.hour !== "23")
        throw new Error("02:30Z local was " + JSON.stringify(late));
    },
  },
];

export interface D1Divergence {
  name: string;
  /** A short, stable description of what this engine did. */
  observe(db: D1Like): Promise<string>;
  /** Observed on the node:sqlite stand-in. */
  standIn: string;
  /** Observed on workerd D1 (miniflare 4.20260730.0, 2026-12-06). */
  workerd: string;
}

async function tables(db: D1Like): Promise<string[]> {
  const r = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' " +
        "AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' " +
        "AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name",
    )
    .all();
  return (r.results as { name: string }[]).map((x) => x.name);
}

/** "rejected" only for the expected error; any other error propagates. */
async function outcome(
  work: () => Promise<string>,
  expected: RegExp,
): Promise<string> {
  try {
    return await work();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : "";
    if (expected.test(text) || expected.test(cause)) return "rejected";
    throw error;
  }
}

// Documented differences, recorded in tools/d1-parity/DIFFERENCES.md. Both
// runners assert their own column, so the record cannot go stale unnoticed.
export const d1Divergences: D1Divergence[] = [
  {
    name: "exec count for two statements on one line",
    async observe(db) {
      const r = (await db.exec("CREATE TABLE a (x); CREATE TABLE b (y);")) as {
        count: number;
      };
      return "count=" + r.count + ";tables=" + (await tables(db)).join(",");
    },
    standIn: "count=2;tables=a,b",
    workerd: "count=1;tables=a,b",
  },
  {
    name: "exec of one statement spanning lines",
    async observe(db) {
      const result = await outcome(async () => {
        const r = (await db.exec(
          "CREATE TABLE c (\n  x INTEGER,\n  y TEXT\n)",
        )) as { count: number };
        return "count=" + r.count;
      }, /incomplete input/i);
      // Schema state is read separately, after a rejection too.
      return result + ";tables=" + (await tables(db)).join(",");
    },
    standIn: "count=1;tables=c",
    workerd: "rejected;tables=",
  },
  {
    name: "PRAGMA foreign_keys=OFF",
    async observe(db) {
      await db.exec(
        "CREATE TABLE p (id INTEGER PRIMARY KEY);" +
          "CREATE TABLE q (pid INTEGER REFERENCES p(id));",
      );
      const pragma = await outcome(async () => {
        await db.prepare("PRAGMA foreign_keys=OFF").run();
        return "accepted";
      }, /PRAGMA/i);
      const orphan = await outcome(async () => {
        await db.prepare("INSERT INTO q (pid) VALUES (9)").run();
        return "not enforced";
      }, /FOREIGN KEY/i);
      // A valid child must still insert: enforcement did not break writes.
      await db.prepare("INSERT INTO p (id) VALUES (1)").run();
      await db.prepare("INSERT INTO q (pid) VALUES (1)").run();
      return (
        pragma +
        ";" +
        (orphan === "rejected" ? "enforced" : orphan) +
        ";valid=ok"
      );
    },
    standIn: "rejected;enforced;valid=ok",
    workerd: "accepted;enforced;valid=ok",
  },
];
