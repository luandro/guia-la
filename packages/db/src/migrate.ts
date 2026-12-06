import { join } from "node:path";

export const MIGRATIONS_DIR = join(import.meta.dirname, "..", "drizzle");

export function splitStatements(...args: unknown[]): string[] {
  throw new Error("not implemented " + args.length);
}

export function applyMigrations(...args: unknown[]): Promise<void> {
  throw new Error("not implemented " + args.length);
}
