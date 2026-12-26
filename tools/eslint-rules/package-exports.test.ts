// Manifest guard: a shared package must expose its source through an
// explicit root export map, and nothing else. Add one row per package as it
// gets sealed; each row checks the whole `exports` object, so a stray deep
// export fails here instead of leaking into another package's build.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

/** Package name -> manifest path, relative to the repo root. */
const MANIFESTS: Record<string, string> = {
  "api-client": "packages/api-client/package.json",
  contracts: "packages/contracts/package.json",
  ui: "packages/ui/package.json",
  "widget-sdk": "packages/widget-sdk/package.json",
};

const readManifest = (path: string) =>
  JSON.parse(readFileSync(resolve(ROOT, path), "utf8"));

describe.each(Object.entries(MANIFESTS))("%s manifest", (name, manifest) => {
  it(`${name} exports only its existing root`, () => {
    const { exports } = readManifest(manifest);

    expect(exports).toEqual({ ".": "./src/index.ts" });
    expect(existsSync(resolve(ROOT, "packages", name, "src/index.ts"))).toBe(
      true,
    );
  });
});
