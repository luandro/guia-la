// Wrangler, Cloudflare's own command line, at the version this repository
// already pins for web previews (tools/web-preview).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { repoRoot, workerConfig } from "./worker-config.ts";
import type { WorkerSettings } from "./worker-config.ts";

const binary = join(repoRoot, "tools/web-preview/node_modules/.bin/wrangler");
const env = {
  ...process.env,
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_HIDE_BANNER: "true",
};

/** Runs one Wrangler command and returns what it printed. */
export type RunWrangler = (args: string[]) => string;

export const runWrangler: RunWrangler = (args) => {
  const done = spawnSync(binary, args, {
    cwd: repoRoot,
    env,
    encoding: "utf8",
    // Wrangler asks its own questions on the terminal; output is read here.
    stdio: ["inherit", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (done.error) throw done.error;
  if (done.status !== 0) {
    throw new Error(
      `wrangler ${args.slice(0, 3).join(" ")} failed:\n` +
        (done.stderr + done.stdout).trim(),
    );
  }
  return done.stdout;
};

/** Start a Wrangler command that keeps running (wrangler dev). */
export const startWrangler = (args: string[]): ChildProcess =>
  spawn(binary, args, { cwd: repoRoot, env, stdio: "pipe", detached: true });

/** Write the Wrangler configuration into `dir` and return its path. */
export function writeConfig(settings: WorkerSettings, dir: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "wrangler.json");
  writeFileSync(path, JSON.stringify(workerConfig(settings), null, 2) + "\n");
  return path;
}
