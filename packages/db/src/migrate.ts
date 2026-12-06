import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const MIGRATIONS_DIR = join(import.meta.dirname, "..", "drizzle");

interface Executor {
  prepare(sql: string): { run(): Promise<unknown> };
}

/**
 * Split drizzle-kit output on its statement-breakpoint markers. PRAGMA lines
 * are dropped: drizzle emits PRAGMA foreign_keys=OFF/ON around table rebuilds
 * (not in 0000), and D1 rejects PRAGMA; D1 keeps foreign keys on and defers
 * them inside batches itself. Revisit when the first rebuild migration lands.
 */
export function splitStatements(sql: string): string[] {
  return sql
    .split("--> statement-breakpoint")
    .map((part) =>
      part
        .split("\n")
        .filter((line) => !/^\s*PRAGMA\b/i.test(line))
        .join("\n")
        .trim(),
    )
    .filter((statement) => statement.length > 0);
}

/**
 * Apply every drizzle/*.sql file in name order. One prepare().run() per
 * statement: workerd D1 exec() rejects a statement spanning lines
 * (tools/d1-parity/DIFFERENCES.md).
 */
export async function applyMigrations(
  db: Executor,
  dir: string = MIGRATIONS_DIR,
): Promise<void> {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    for (const statement of splitStatements(
      readFileSync(join(dir, file), "utf8"),
    )) {
      await db.prepare(statement).run();
    }
  }
}
