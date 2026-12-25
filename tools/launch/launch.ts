#!/usr/bin/env node
// The owner's launch commands (docs/runbooks/launch.md):
//
//   pnpm launch:test          put the test site online, with made-up content
//   pnpm launch:back <site>   bring back the version before (test or live)
//
// Each one says what it will change and waits for a yes.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { checkSite } from "./check-site.ts";
import { goBack, putOnline, Stopped } from "./cloudflare.ts";
import type { OnlineEnv, Tools } from "./cloudflare.ts";
import { sampleContent } from "./sample-content.ts";
import { repoRoot } from "./worker-config.ts";
import { runWrangler } from "./wrangler.ts";

function run(
  command: string,
  args: string[],
  env: Record<string, string | undefined>,
) {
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

const tools: Tools = {
  wrangler: runWrangler,
  say: (line) => console.log(line),
  async confirm(question) {
    const prompt = createInterface(process.stdin, process.stdout);
    const answer = await prompt.question(`\n${question} Type yes: `);
    prompt.close();
    return answer.trim().toLowerCase() === "yes";
  },
  buildSite(env: OnlineEnv) {
    console.log("Building the site. This takes a minute or two…");
    const build = {
      APP_ENV: env === "live" ? "production" : "staging",
      APP_VARIANT: "cotijuba-web",
      // Unset: the site reads the API at its own address.
      APP_API_URL: undefined,
    };
    run("pnpm", ["compose", "--profile", "cotijuba-web"], build);
    run(
      "pnpm",
      ["--dir", "apps/app", "exec", "expo", "export", "-p", "web", "--clear"],
      build,
    );
    // The gates every export passes in CI.
    run("pnpm", ["bundle:scan"], build);
    run("pnpm", ["credentials:check"], build);
    return join(repoRoot, "apps/app/dist");
  },
  checkSite,
  now: () => new Date(),
};

function commit(): string {
  const id = run("git", ["rev-parse", "HEAD"], {}).trim();
  const changed = run("git", ["status", "--porcelain"], {}).trim() !== "";
  return changed ? `${id}-changed` : id;
}

async function main([command, site]: string[]): Promise<void> {
  if (command === "test") {
    const content = parseCheckedContent(sampleContent(new Date()), "pt-BR");
    if (!content.ok) throw new Error(content.error.message);
    const origin = await putOnline(tools, {
      env: "test",
      content: content.value,
      commit: commit(),
    });
    console.log(
      `\nThe test site is online: ${origin}\n` +
        "Its places, boats and moto-taxis are made up. Try it on your phone.",
    );
  } else if (command === "back" && (site === "test" || site === "live")) {
    await goBack(tools, site);
  } else {
    throw new Stopped("Use: pnpm launch:test, or pnpm launch:back test|live");
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(
    error instanceof Stopped ? `\n${error.message}` : `\nIt failed: ${error}`,
  );
  process.exitCode = 1;
});
