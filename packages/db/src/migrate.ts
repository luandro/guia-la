import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// TEST-ONLY (exported as @guia-la/db/test-migrate): imports @guia-la/testing,
// which must never reach production code. packages/db/src/round2.test.ts
// fails if a non-test source imports it.
import { splitStatements } from "@guia-la/testing/sql-split";

export { splitStatements };

export const MIGRATIONS_DIR = join(import.meta.dirname, "..", "drizzle");

interface Statement {
  run(): Promise<unknown>;
  bind(...values: unknown[]): Statement;
  all(): Promise<{ results: unknown[] }>;
}
interface Executor {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
}

/**
 * Apply every drizzle/*.sql file in name order, one prepare().run() per
 * statement (workerd D1 exec() rejects statements spanning lines). Each
 * applied file is recorded in migrations_log with the sha256 of its text. A
 * file whose name is already recorded is skipped, and fails when its hash
 * differs: an applied migration must never be edited.
 */
export async function applyMigrations(
  db: Executor,
  dir: string = MIGRATIONS_DIR,
): Promise<void> {
  const logged = async (sql: string, ...values: unknown[]) =>
    (await db
      .prepare(sql)
      .bind(...values)
      .all()) as { results: { hash?: string }[] };
  const hasLog = async () =>
    (
      await logged(
        "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'migrations_log'",
      )
    ).results.length > 0;

  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const text = readFileSync(join(dir, file), "utf8");
    const name = file.replace(/\.sql$/, "");
    const hash = createHash("sha256").update(text).digest("hex");
    if (await hasLog()) {
      const [row] = (
        await logged("SELECT hash FROM migrations_log WHERE name = ?", name)
      ).results;
      if (row) {
        if (row.hash !== hash) {
          throw new Error(
            "migration " +
              name +
              " changed after it was applied: recorded hash " +
              row.hash +
              ", file hash " +
              hash,
          );
        }
        continue;
      }
    }
    // One batch per file: the file's statements and its log row commit
    // together or not at all (batch is D1's only atomic path). The log table
    // is created by 0000, so its insert comes last in the same batch.
    await db.batch([
      ...splitStatements(text).map((statement) => db.prepare(statement)),
      db
        .prepare(
          "INSERT INTO migrations_log (name, hash, applied_at) VALUES (?, ?, ?)",
        )
        .bind(name, hash, Date.now()),
    ]);
  }
}
