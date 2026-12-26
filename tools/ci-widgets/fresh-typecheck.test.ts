import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempDisposableSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
);

it("typechecks the app in a fresh checkout without generated output", () => {
  const checkout = mkdtempSync(join(tmpdir(), "guia-fresh-typecheck-"));
  try {
    const tracked = execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      env,
      encoding: "utf8",
    })
      .split("\0")
      .filter(Boolean);

    for (const file of tracked) {
      const destination = join(checkout, file);
      mkdirSync(dirname(destination), { recursive: true });
      cpSync(join(root, file), destination);
    }

    const directories = new Set([".", ...tracked.map((file) => dirname(file))]);
    for (const directory of directories) {
      const modules = resolve(root, directory, "node_modules");
      if (existsSync(modules)) {
        symlinkSync(modules, join(checkout, directory, "node_modules"), "dir");
      }
    }

    expect(existsSync(join(checkout, "apps/app/src/generated"))).toBe(false);
    const result = spawnSync("pnpm", ["--dir", "apps/app", "typecheck"], {
      cwd: checkout,
      env,
      encoding: "utf8",
      timeout: 55_000,
    });
    expect(
      result.status,
      `${result.error ?? ""}\n${result.stdout}\n${result.stderr}`,
    ).toBe(0);
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}, 60_000);

it.each(["success", "failure"] as const)(
  "leaves no fresh checkout in the temp directory after typecheck %s",
  (outcome) => {
    using temp = mkdtempDisposableSync(join(tmpdir(), "guia-leak-test-"));
    const childEnv: NodeJS.ProcessEnv = { ...env, TMPDIR: temp.path };
    const failureMessage = "injected app typecheck failure";

    // The checkout lifecycle is independent of pnpm's dependency state.
    const bin = join(temp.path, "bin");
    mkdirSync(bin);
    const status = outcome === "success" ? 0 : 42;
    writeFileSync(
      join(bin, "pnpm"),
      `#!/bin/sh\n[ "$*" = '--dir apps/app typecheck' ] || exit 2\necho '${failureMessage}' >&2\nexit ${status}\n`,
      { mode: 0o700 },
    );
    childEnv.PATH = `${bin}:${env.PATH}`;

    const checkoutEntries = () =>
      readdirSync(temp.path).filter((entry) =>
        entry.startsWith("guia-fresh-typecheck-"),
      );
    const before = new Set(checkoutEntries());
    const result = spawnSync(
      process.execPath,
      [
        join(root, "node_modules/vitest/vitest.mjs"),
        "run",
        "--project",
        "tools",
        fileURLToPath(import.meta.url),
        "--testNamePattern",
        "^typechecks the app in a fresh checkout without generated output$",
      ],
      { cwd: root, env: childEnv, encoding: "utf8", timeout: 70_000 },
    );
    const added = checkoutEntries().filter((entry) => !before.has(entry));
    const output = `${result.stdout}\n${result.stderr}`;

    expect(result.error).toBeUndefined();
    if (outcome === "failure") {
      expect(result.status, output).toBe(1);
      expect(output).toContain(failureMessage);
    } else {
      expect(result.status, output).toBe(0);
    }
    expect(added).toEqual([]);
  },
  75_000,
);
