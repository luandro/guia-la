import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

// Issue #145: with typedRoutes on, every `expo start` runs Expo's typed-routes
// setup, which upserts an `expo-env.d.ts` line into .gitignore, rewrites
// expo-env.d.ts from its template and may extend tsconfig.json's include.
// All three files are tracked, so each writer must be a no-op on them, or a
// clean checkout shows a diff after `pnpm dev`. This runs Expo's own writers
// (from the installed @expo/cli) against copies of the tracked files; an
// Expo upgrade that changes a template fails here instead of in `git status`.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const app = join(root, "apps", "app");
const fromExpo = createRequire(
  createRequire(join(app, "package.json")).resolve("expo/package.json"),
);
const cli = (path: string) =>
  fromExpo(`@expo/cli/build/src/${path}`) as Record<
    string,
    (...args: string[]) => unknown
  >;

const files = [".gitignore", "expo-env.d.ts", "tsconfig.json"];

describe("Expo typed-routes setup on the tracked app files", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("leaves .gitignore, expo-env.d.ts and tsconfig.json unchanged", async () => {
    const dir = mkdtempSync(join(tmpdir(), "expo-startup-"));
    dirs.push(dir);
    for (const f of files) copyFileSync(join(app, f), join(dir, f));

    // The same three writers startTypescriptTypeGenerationAsync awaits.
    cli("utils/mergeGitIgnorePaths").upsertGitIgnoreContents(
      join(dir, ".gitignore"),
      "expo-env.d.ts",
    );
    await cli("start/server/type-generation/expo-env").writeExpoEnvDTS(dir);
    await cli("start/server/type-generation/tsconfig").forceUpdateTSConfig(dir);

    for (const f of files) {
      expect(readFileSync(join(dir, f), "utf8"), f).toBe(
        readFileSync(join(app, f), "utf8"),
      );
    }
  });
});
