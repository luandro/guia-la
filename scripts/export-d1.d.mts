import type { Manifest } from "./lib/d1-dump.mjs";

export interface ExportResult {
  dumpPath: string;
  manifestPath: string;
  manifest: Manifest;
}

export function exportD1(opts: {
  db: string;
  outDir: string;
  /** Injected clock for the file stamp and createdAt (tests only). */
  now?: () => Date;
}): ExportResult;
