// startLocalApi(): the child of the web E2E server, and what it leaves behind.
//
// Failure class: a command that has to be killed runs none of its own
// clean-up, so whatever it wrote to its temporary directory stays on disk and
// the runtime it started (workerd) keeps running.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { descendants, startLocalApi } from "./local-api.mjs";

let cwd: string;
let state: string | undefined;
let runtime: number | undefined;

/** Running, not merely unreaped: a zombie has ended. */
function isRunning(pid: number): boolean {
  const stat = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], {
    encoding: "utf8",
  }).stdout.trim();
  return stat !== "" && !stat.startsWith("Z");
}

/** A stand-in for the command: writes state, reports it, never gets ready. */
const STUCK = `
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.on("SIGTERM", () => {});
const dir = mkdtempSync(join(tmpdir(), "local-api-stuck-"));
writeFileSync(join(dir, "db.sqlite"), "state");
const runtime = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
process.stderr.write("runtime " + runtime.pid + "\\nstate in " + dir + "\\n");
setInterval(() => {}, 1000);
`;

beforeEach(() => {
  state = undefined;
  runtime = undefined;
  cwd = mkdtempSync(join(tmpdir(), "local-api-root-"));
  for (const dir of ["local-api", "d1-parity"]) {
    mkdirSync(join(cwd, "tools", dir), { recursive: true });
  }
  writeFileSync(join(cwd, "package.json"), '{"type":"module"}');
  writeFileSync(join(cwd, "tools", "d1-parity", "ts-resolve.mjs"), "");
  writeFileSync(join(cwd, "tools", "local-api", "local-api.ts"), STUCK);
});

afterEach(() => {
  if (runtime !== undefined && isRunning(runtime)) {
    process.kill(runtime, "SIGKILL");
  }
  if (state !== undefined) rmSync(state, { recursive: true, force: true });
  rmSync(cwd, { recursive: true, force: true });
});

it("a start that ignores the stop signal is killed and leaves no temp state and no runtime", async () => {
  const cancel = new AbortController();
  let log = "";
  const start = startLocalApi({
    cwd,
    graceMs: 200,
    signal: cancel.signal,
    stderr: (text: string) => {
      log += text;
      runtime ??= Number(/^runtime (\d+)$/m.exec(log)?.[1]) || undefined;
      state ??= /^state in (.+)$/m.exec(log)?.[1];
      if (state !== undefined) cancel.abort();
    },
  });
  await expect(start).rejects.toThrow(/cancelled|exited/);
  expect(state, `the command never wrote its state: ${log}`).toBeDefined();
  expect(existsSync(state as string)).toBe(false);
  expect(runtime).toBeDefined();
  await vi.waitFor(() => expect(isRunning(runtime as number)).toBe(false), {
    timeout: 5_000,
  });
}, 30_000);

it("only the command's own processes count as its descendants", () => {
  const listing =
    "    1     0\n   10     1\n   11    10\n   12    11\n   20     1\n";
  expect(descendants(10, listing)).toEqual([11, 12]);
  // A command that could not be spawned has no pid: nothing is below it.
  expect(descendants(undefined, listing)).toEqual([]);
});
