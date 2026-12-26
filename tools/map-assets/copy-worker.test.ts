import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { expect, it } from "vitest";

import { copyWorker, workerPath } from "./copy-worker.mjs";

// A worker of another version draws a blank map and nothing else notices.
it("copies the installed map library's own worker to the map's address", () => {
  const publicDir = mkdtempSync(join(tmpdir(), "guia-map-"));
  try {
    const target = copyWorker(publicDir);
    expect(target).toBe(join(publicDir, workerPath()));
    const installed = createRequire(
      resolve(import.meta.dirname, "../../packages/map/package.json"),
    ).resolve("maplibre-gl/dist/maplibre-gl-worker.mjs");
    expect(readFileSync(target)).toEqual(readFileSync(installed));
  } finally {
    rmSync(publicDir, { recursive: true, force: true });
  }
});
