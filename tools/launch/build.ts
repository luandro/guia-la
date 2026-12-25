// The site build a launch sends: the app's web export, with the owner's
// content when there is some, and with the gates every export passes in CI.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";

import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { copyPhotos, refuseMadeUp, writeSiteContent } from "./site-content.ts";
import { buildRoot, repoRoot, type LaunchEnv } from "./worker-config.ts";

export function run(
  command: string,
  args: string[],
  env: Record<string, string | undefined> = {},
): string {
  const done = spawnSync(command, args, {
    cwd: repoRoot,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (done.error) throw done.error;
  if (done.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed:\n${done.stdout}${done.stderr}`,
    );
  }
  return done.stdout;
}

/** The owner's content file, and what it holds. */
export interface ContentFile {
  path: string;
  content: CheckedContent;
}

/** Export the site and return its directory. No file means the fixtures. */
export function exportSite(env: LaunchEnv, file?: ContentFile): string {
  console.log("Building the site. This takes a minute or two…");
  const contentDir = join(buildRoot, "content");
  if (file) writeSiteContent(file.content, contentDir);
  const build = {
    APP_ENV: env === "live" ? "production" : "staging",
    APP_VARIANT: "cotijuba-web",
    // Unset: the site reads the API at its own address.
    APP_API_URL: undefined,
    APP_CONTENT_DIR: file ? contentDir : undefined,
  };
  run("pnpm", ["compose", "--profile", "cotijuba-web"], build);
  run("pnpm", ["map:assets"], build);
  run(
    "pnpm",
    ["--dir", "apps/app", "exec", "expo", "export", "-p", "web", "--clear"],
    build,
  );
  run("pnpm", ["bundle:scan"], build);
  run("pnpm", ["credentials:check"], build);
  const site = join(repoRoot, "apps/app/dist");
  if (file) {
    refuseMadeUp(site);
    copyPhotos(file.content, join(dirname(file.path), "photos"), site);
  }
  return site;
}
