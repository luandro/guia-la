#!/usr/bin/env node
// Restore drill (07-10): restores a local D1 export into a fresh scratch
// database, checks integrity, foreign keys, per-table content digests and the
// schema, then reads both restored destinations through the repository and
// expects zero cross-tenant rows. `--target scratch` only: a remote restore is
// an owner-run path (docs/runbooks/backup-restore.md).
import { fileURLToPath } from "node:url";

/**
 * @param {{
 *   dump: string;
 *   manifest?: string;
 *   target: string;
 *   keep?: boolean;
 *   afterRestore?: (scratchPath: string) => void;
 *   repositoryFor?: (db: unknown) => unknown;
 * }} opts
 */
export async function runDrill(opts) {
  void opts;
  return {
    ok: false,
    exitCode: 1,
    tables: {},
    integrity: [],
    foreignKeyViolations: [],
    tenancy: { destinations: [], rowsRead: 0, crossRows: 0 },
    failures: [{ check: "restore", detail: "not implemented (07-10)" }],
  };
}

/** @param {Awaited<ReturnType<typeof runDrill>>} report */
export function formatReport(report) {
  const lines = report.failures.map(
    (f) =>
      "restore-drill: FAIL " +
      f.check +
      (f.table ? " " + f.table : "") +
      ": " +
      f.detail,
  );
  if (report.ok) {
    const tables = Object.keys(report.tables).length;
    return {
      stdout: "restore-drill: OK (" + tables + " tables, 0 rows, crossRows 0)",
      stderr: "",
    };
  }
  lines.push("restore-drill: FAILED (" + report.failures.length + ")");
  return { stdout: "", stderr: lines.join("\n") };
}

function parse(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--keep") opts.keep = true;
    else if (arg === "--target") opts.target = argv[++i];
    else if (arg === "--dump") opts.dump = argv[++i];
    else if (arg === "--manifest") opts.manifest = argv[++i];
    else return "unknown argument " + arg;
  }
  if (!opts.dump) return "--dump is required";
  return opts;
}

async function main(argv) {
  const parsed = parse(argv);
  if (typeof parsed === "string") {
    console.error("restore-drill: " + parsed);
    return 2;
  }
  const report = await runDrill(parsed);
  const { stdout, stderr } = formatReport(report);
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  return report.exitCode;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
