#!/usr/bin/env node
// 07-10 demo: builds an A/B fixture database, exports it and runs the
// restore drill, printing the same report the CLI prints. Run with:
//   node --import ./tools/d1-parity/ts-resolve.mjs scripts/backup-drill-demo.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { abIds, seedAB } from "../packages/db/src/ab-fixture.test-helper.ts";
import { applyMigrations } from "../packages/db/src/migrate.ts";
import { createTestD1 } from "../packages/testing/src/d1.ts";

import { exportD1 } from "./export-d1.mjs";
import { formatReport, runDrill } from "./restore-drill.mjs";

const dir = mkdtempSync(join(tmpdir(), "backup-drill-demo-"));
try {
  const source = join(dir, "source.sqlite");
  const d1 = createTestD1({ filename: source });
  await applyMigrations(d1);
  await seedAB(d1);
  // The drill's A/B expectations come from the seed, not from the restored
  // database: a restore that lost tenant B cannot pass by comparing A with A.
  const fixture = {
    placeSlug: "praia",
    tideStation: "st",
    source: "prov",
    destinations: Object.fromEntries(
      ["a", "b"].map((tag) => [
        abIds(tag).destination,
        {
          placeId: abIds(tag).place,
          tideId: abIds(tag).tide,
          failureReason: "seed-" + tag,
        },
      ]),
    ),
  };

  const exported = exportD1({ db: source, outDir: join(dir, "backup") });
  const tableCount = Object.keys(exported.manifest.tables).length;
  const rowCount = Object.values(exported.manifest.tables).reduce(
    (n, table) => n + table.rows,
    0,
  );
  console.log(
    "export-d1: " +
      tableCount +
      " tables, " +
      rowCount +
      " rows, format " +
      exported.manifest.format +
      " (sqlite " +
      exported.manifest.sqliteVersion +
      ")",
  );

  const report = await runDrill({
    dump: exported.dumpPath,
    target: "scratch",
    fixture,
  });
  const { stdout, stderr } = formatReport(report);
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  process.exitCode = report.exitCode;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
