import type { DatabaseSync } from "node:sqlite";

export const DUMP_FORMAT: 1;

export interface TableDigest {
  rows: number;
  sha256: string;
}

export interface SchemaObject {
  type: string;
  name: string;
  tbl_name: string;
  sql: string;
}

/** What a backup dir holds beside the SQL: enough to verify a restore. */
export interface Manifest {
  format: 1;
  createdAt: string;
  sqliteVersion: string;
  /** Every user table plus sqlite_sequence, by name. */
  tables: Record<string, TableDigest>;
  /** "table:places" | "index:..." | ... -> sha256 of the CREATE SQL. */
  schema: Record<string, string>;
}

export type DumpErrorCode = "virtual_table" | "nul_in_text" | "bad_value";

export class DumpError extends Error {
  readonly code: DumpErrorCode;
  readonly table?: string;
  constructor(code: DumpErrorCode, message: string, table?: string);
}

export function userObjects(db: DatabaseSync): SchemaObject[];
export function dataTables(db: DatabaseSync): string[];
export function sha256(text: string): string;
export function tableDigest(db: DatabaseSync, table: string): TableDigest;
export function buildManifest(db: DatabaseSync, now: Date): Manifest;
export function dumpSql(db: DatabaseSync): string;
