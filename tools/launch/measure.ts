#!/usr/bin/env node
// pnpm launch:measure — processing time per API request, on this computer.
//
// Cloudflare's free plan stops a Worker that keeps using more than 10 ms of
// CPU time per request. This runs the launch bundle in workerd, Cloudflare's
// own runtime, and reads the runtime's CPU time from the kernel around many
// requests. That total also holds the local HTTP server and the database
// engine, which Cloudflare does not charge to the request, so it is an upper
// bound for this computer. Cloudflare's machines differ: measure again there.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism, cpus, tmpdir } from "node:os";
import { join } from "node:path";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { contentSql } from "./content-sql.ts";
import { sampleContent } from "./sample-content.ts";
import { repoRoot } from "./worker-config.ts";
import { runWrangler, writeConfig } from "./wrangler.ts";

interface Runtime {
  ready: Promise<URL>;
  getD1Database(
    name: string,
  ): Promise<{ prepare(sql: string): { run(): Promise<unknown> } }>;
  dispose(): Promise<void>;
}
// Installed for tools/d1-parity only.
const { Miniflare } = createRequire(
  join(repoRoot, "tools/d1-parity/package.json"),
)("miniflare") as { Miniflare: new (options: object) => Runtime };

const API = "/v1/destinations/cotijuba";
const ROUTES = {
  "no database": "/v1/meta/build",
  destination: API,
  "next boats": `${API}/boats/next`,
  "boat timetable": `${API}/boats/schedules`,
  "moto-taxi list": `${API}/services`,
  "places list": `${API}/places`,
  "one place": `${API}/places/praia-da-ponta-norte`,
  "tides (none loaded)": `${API}/tides`,
};
const REQUESTS = 400;
const FRESH_STARTS = 8;

const scratch = mkdtempSync(join(tmpdir(), "launch-measure-"));
const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
if (!parsed.ok) throw new Error(parsed.error.message);
const sql = contentSql(parsed.value, "local");

const config = writeConfig(
  {
    env: "local",
    siteDir: scratch,
    databaseId: "local",
    build: { commit: "measure", builtAt: new Date().toISOString() },
  },
  scratch,
);
const bundleDir = join(scratch, "bundle");
await runWrangler(["deploy", "--dry-run", "-c", config, "--outdir", bundleDir]);
const script = readFileSync(join(bundleDir, "index.js"), "utf8");

/** The workerd processes this process started. */
function runtimePids(): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .map(Number)
    .filter((pid) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        const [, parent] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        return stat.includes("(workerd)") && Number(parent) === process.pid;
      } catch {
        return false;
      }
    });
}

/** CPU milliseconds a process has used so far, all threads. */
function cpuMs(pid: number): number {
  let nanoseconds = 0;
  for (const thread of readdirSync(`/proc/${pid}/task`)) {
    const stat = readFileSync(`/proc/${pid}/task/${thread}/schedstat`, "utf8");
    nanoseconds += Number(stat.split(" ")[0]);
  }
  return nanoseconds / 1e6;
}

async function start() {
  const mf = new Miniflare({
    modules: true,
    script,
    compatibilityDate: "2026-07-01",
    cf: false,
    d1Databases: { DB: "measure" },
    d1Persist: join(scratch, "d1"),
  });
  const origin = (await mf.ready).origin;
  const [pid] = runtimePids();
  if (pid === undefined) throw new Error("workerd is not running");
  const get = async (path: string) => {
    const res = await fetch(origin + path);
    await res.arrayBuffer();
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  };
  return { mf, pid, get };
}

const setup = await start();
const db = await setup.mf.getD1Database("DB");
const migrations = join(repoRoot, "packages/db/drizzle");
for (const name of readdirSync(migrations)
  .filter((n) => n.endsWith(".sql"))
  .sort()) {
  const text = readFileSync(join(migrations, name), "utf8");
  for (const statement of text.split("--> statement-breakpoint")) {
    if (statement.trim()) await db.prepare(statement).run();
  }
}
for (const statement of sql.split(";\n")) {
  if (statement.trim()) await db.prepare(statement).run();
}
await setup.mf.dispose();

console.log(
  `launch: ${cpus()[0]?.model ?? "unknown CPU"}, ${availableParallelism()} cores, Node ${process.version}`,
);
console.log(
  "route                 warm ms/request   first request ms (median, worst)",
);
for (const [label, path] of Object.entries(ROUTES)) {
  const first: number[] = [];
  let warm = 0;
  for (let run = 0; run < FRESH_STARTS; run++) {
    const { mf, pid, get } = await start();
    const before = cpuMs(pid);
    await get(path);
    first.push(cpuMs(pid) - before);
    if (run === FRESH_STARTS - 1) {
      for (let i = 0; i < 50; i++) await get(path);
      const from = cpuMs(pid);
      for (let i = 0; i < REQUESTS; i++) await get(path);
      warm = (cpuMs(pid) - from) / REQUESTS;
    }
    await mf.dispose();
  }
  first.sort((a, b) => a - b);
  console.log(
    `${label.padEnd(22)}${warm.toFixed(2).padStart(8)}${(first[first.length >> 1] ?? 0).toFixed(1).padStart(18)}${(first.at(-1) ?? 0).toFixed(1).padStart(8)}`,
  );
}
rmSync(scratch, { recursive: true, force: true });
