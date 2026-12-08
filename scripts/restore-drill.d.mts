import type { RepositoryContext } from "../packages/db/src/index.ts";
import type { TableDigest } from "./lib/d1-dump.mjs";

export type DrillCheck =
  | "schema"
  | "rows"
  | "checksum"
  | "missing_table"
  | "extra_table"
  | "integrity_check"
  | "foreign_key_check"
  | "tenancy_cross"
  | "tenancy_missing"
  | "restore"
  | "input";

export interface DrillFailure {
  check: DrillCheck;
  table?: string;
  detail: string;
}

export interface DrillReport {
  ok: boolean;
  exitCode: 0 | 1 | 2;
  tables: Record<string, { expected: TableDigest; actual: TableDigest | null }>;
  /** ["ok"] when clean. */
  integrity: string[];
  foreignKeyViolations: {
    table: string;
    rowid: number | null;
    parent: string;
  }[];
  tenancy: { destinations: string[]; rowsRead: number; crossRows: number };
  failures: DrillFailure[];
}

/** A/B seed expectations the tenancy probe checks independently of scratch. */
export interface TenancyFixture {
  placeSlug: string;
  tideStation: string;
  source: string;
  /** destination row id -> the row ids and failure reason that tenant owns. */
  destinations: Record<
    string,
    { placeId: string; tideId: string; failureReason: string }
  >;
}

export interface DrillOptions {
  dump?: string;
  /** A published backup directory: exactly one .sql file in it. */
  backup?: string;
  /** Default: the dump path with .sql replaced by .manifest.json. */
  manifest?: string;
  /** Must be "scratch". */
  target: string;
  keep?: boolean;
  /** Test seams. */
  afterRestore?: (scratchPath: string) => void;
  repositoryFor?: (db: unknown) => RepositoryContext;
  fixture?: TenancyFixture;
}

export function runDrill(opts: DrillOptions): Promise<DrillReport>;
export function formatReport(report: DrillReport): {
  stdout: string;
  stderr: string;
};
