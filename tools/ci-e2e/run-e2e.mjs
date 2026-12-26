#!/usr/bin/env node
// `pnpm e2e`: the web E2E gate. CI's "E2E journeys" step runs it with no
// argument, and then it runs both parts: the default specs over the static
// export, and the specs that read the real API Worker in workerd
// (PLAYWRIGHT_LOCAL_API=1; playwright.e2e.config.ts). Both always run, so one
// failure does not hide the other, and the command fails when either does.
//
// Anything more specific (a spec, an option, a scratch export, or the
// local-API part alone) is passed to Playwright once, as it is.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Each of these points the config at a scratch export. */
const EXPORT_ROOTS = [
  "PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT",
  "PLAYWRIGHT_WIDGET_EXPORT_ROOT",
];

/**
 * The Playwright runs of one `pnpm e2e`.
 *
 * @param {string[]} args the command's arguments
 * @param {Record<string, string | undefined>} env its environment
 * @returns {{ args: string[], env: Record<string, string | undefined> }[]}
 */
export function e2eRuns(args, env) {
  const command = ["test", "-c", "playwright.e2e.config.ts", ...args];
  const asked =
    args.length > 0 ||
    // The config turns the mode on for "1" alone.
    env.PLAYWRIGHT_LOCAL_API === "1" ||
    EXPORT_ROOTS.some((name) => env[name]);
  if (asked) return [{ args: command, env }];
  return [
    { args: command, env },
    { args: command, env: { ...env, PLAYWRIGHT_LOCAL_API: "1" } },
  ];
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  let failed = false;
  for (const run of e2eRuns(process.argv.slice(2), process.env)) {
    const { status } = spawnSync(process.execPath, [cli, ...run.args], {
      cwd: root,
      env: run.env,
      stdio: "inherit",
    });
    if (status !== 0) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
