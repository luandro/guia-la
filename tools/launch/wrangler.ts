// Wrangler, Cloudflare's own command line, at the version this repository
// already pins for web previews (tools/web-preview).
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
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

/** Runs one Wrangler command and resolves with what it printed. */
export type RunWrangler = (
  args: string[],
  extraEnv?: Record<string, string>,
) => Promise<string>;

export const runWrangler: RunWrangler = async (args, extraEnv) => {
  const child = spawn(binary, args, {
    cwd: repoRoot,
    env: { ...env, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
  child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));
  const [code] = (await once(child, "close")) as [number | null];
  if (code !== 0) {
    throw new Error(
      `wrangler ${args.slice(0, 3).join(" ")} failed:\n` +
        (stderr + stdout).trim(),
    );
  }
  return stdout;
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
