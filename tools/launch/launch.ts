#!/usr/bin/env node
// The owner's launch commands (docs/runbooks/launch.md):
//
//   pnpm launch:test [--content <file>]    the test site; made-up content
//                                          unless a file is given
//   pnpm launch:live --content <file> [--domain <domain>]
//   pnpm launch:back test|live             bring back the version before
//
// Each one says what it will change and waits for a yes.
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { exportSite, run, type ContentFile } from "./build.ts";
import { checkSite } from "./check-site.ts";
import { goBack, putOnline, Stopped } from "./cloudflare.ts";
import type { Tools } from "./cloudflare.ts";
import { sampleContent } from "./sample-content.ts";
import { readContentFile } from "./site-content.ts";
import { runWrangler } from "./wrangler.ts";

const tools = (file?: ContentFile): Tools => ({
  wrangler: runWrangler,
  say: (line) => console.log(line),
  async confirm(question) {
    const prompt = createInterface(process.stdin, process.stdout);
    const answer = await prompt.question(`\n${question} Type yes: `);
    prompt.close();
    return answer.trim().toLowerCase() === "yes";
  },
  buildSite: (env) => exportSite(env, file),
  checkSite,
  now: () => new Date(),
});

/** What is checked out, and whether it differs from its commit. */
function checkout() {
  return {
    commit: run("git", ["rev-parse", "HEAD"]).trim(),
    changed: run("git", ["status", "--porcelain"]).trim() !== "",
  };
}

function sample() {
  const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

async function main(args: string[]): Promise<void> {
  const {
    positionals: [command, site],
    values,
  } = parseArgs({
    args,
    allowPositionals: true,
    options: { content: { type: "string" }, domain: { type: "string" } },
  });
  // pnpm runs this from the repository's root; the owner may be elsewhere.
  const path =
    values.content && resolve(process.env.INIT_CWD ?? ".", values.content);
  const file = path ? { path, content: readContentFile(path) } : undefined;

  if (command === "test") {
    const { commit, changed } = checkout();
    const origin = await putOnline(tools(file), {
      env: "test",
      content: file?.content ?? sample(),
      commit: changed ? `${commit}-changed` : commit,
    });
    console.log(
      `\nThe test site is online: ${origin}\n` +
        (file ? "" : "Its places, boats and moto-taxis are made up. ") +
        "Try it on your phone.",
    );
  } else if (command === "live") {
    if (!file) {
      throw new Stopped("Name the content: pnpm launch:live --content <file>");
    }
    const { commit, changed } = checkout();
    if (changed) {
      throw new Stopped(
        "This clone has changes that aren't in its commit (git status lists them). The live site only takes a commit.",
      );
    }
    const origin = await putOnline(tools(file), {
      env: "live",
      content: file.content,
      commit,
      domain: values.domain,
    });
    console.log(`\nThe live site is online: ${origin}`);
  } else if (command === "back" && (site === "test" || site === "live")) {
    await goBack(tools(), site);
  } else {
    throw new Stopped(
      "Use: pnpm launch:test, pnpm launch:live --content <file>, or pnpm launch:back test|live",
    );
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(
    error instanceof Stopped
      ? `\n${error.message}`
      : `\nIt failed: ${error instanceof Error ? error.message : error}`,
  );
  process.exitCode = 1;
});
