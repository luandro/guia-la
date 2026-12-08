#!/usr/bin/env node
// Deliberate-failure demo 1 (07-12, phase-07.md:204): prove the tenant A/B
// suite catches a real cross-tenant leak. It patches ONE query of
// packages/db/src/repository.ts in place, runs the suite, restores the file,
// and exits 0 only when the trap fired AND the tree is clean again.
//
// Nothing ships: no production hook, no env flag, no test-only branch. The
// patch exists only while this process runs, and a signal restores it too.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { applyLeak } from "./patch.mjs";
import { trapFired } from "./trap.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const relative = "packages/db/src/repository.ts";
const file = join(root, relative);
const trap = "A/B: GET /v1/destinations/:slug/boats/next";

const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });

/** git diff --quiet exits 1 on a difference, which execFileSync throws on. */
const clean = () => {
  try {
    git("diff", "--quiet", "--", relative);
    return true;
  } catch {
    return false;
  }
};

const original = readFileSync(file, "utf8");
if (git("status", "--porcelain", "--", relative).trim() !== "") {
  console.error(`refusing: ${relative} has uncommitted changes`);
  process.exit(2);
}

let restored = false;
const restore = () => {
  if (restored) return;
  restored = true;
  writeFileSync(file, original);
};
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    restore();
    process.exit(130);
  });
}

let output = "";
let failed = false;
try {
  writeFileSync(file, applyLeak(original));
  try {
    output = execFileSync(
      "pnpm",
      [
        "exec",
        "vitest",
        "run",
        "apps/api/test/tenancy/enumerate.test.ts",
        "packages/db/src/repository.test.ts",
        "--reporter=verbose",
      ],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (error) {
    // The suite MUST fail: a passing run is the failure of the demo.
    failed = true;
    output = String(error.stdout ?? "") + String(error.stderr ?? "");
  }
} finally {
  restore();
}

if (!clean()) {
  console.error(`restored file still differs from HEAD: ${relative}`);
  process.exit(3);
}
if (!failed) {
  console.error("trap did not fire: the suite passed with the leak in place");
  process.exit(1);
}
if (!trapFired(output, trap)) {
  console.error(`trap did not fire: no failing case named ${trap}`);
  process.exit(1);
}
for (const line of output.split("\n")) {
  if (line.includes("A/B:") || line.trim().startsWith("FAIL")) {
    console.log(line.trimEnd());
  }
}
console.log("trap fired and the file is restored");
