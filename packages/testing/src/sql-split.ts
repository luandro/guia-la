// Splits drizzle-kit migration SQL into single statements. Dependency-free and
// erasable TypeScript only: packages/db (Node/Vitest) and the parity case set
// (run by plain node against workerd) must load the SAME code.
//
// drizzle-kit separates statements with a "--> statement-breakpoint" line.
// PRAGMA lines are dropped: drizzle emits PRAGMA foreign_keys=OFF/ON around
// table rebuilds, and D1 rejects PRAGMA. A migration that needs that rebuild
// is refused by tools/migration-guard (PRAGMA plus __new_), so stripping is
// only ever applied to harmless PRAGMA lines.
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
