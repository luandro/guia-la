#!/usr/bin/env node
// Copies MapLibre's worker file from the installed package into the app's
// public folder, where the site serves it (packages/map/src/worker-url.ts
// says where). Runs before every web export; the copy is git-ignored.
//
// Fails when the installed version is not the one the address names: the map
// would stay blank in a browser and no type check would notice.
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const mapPackage = join(repoRoot, "packages/map/package.json");

/** The address packages/map gives MapLibre, read from its source. */
export function workerPath() {
  const source = readFileSync(
    join(repoRoot, "packages/map/src/worker-url.ts"),
    "utf8",
  );
  const path = /MAP_WORKER_URL = "(\/map\/[^"]+)"/.exec(source)?.[1];
  if (!path) throw new Error("no MAP_WORKER_URL in packages/map");
  return path;
}

export function copyWorker(publicDir = join(repoRoot, "apps/app/public")) {
  const library = createRequire(mapPackage).resolve(
    "maplibre-gl/dist/maplibre-gl.css",
  );
  const { version } = JSON.parse(
    readFileSync(join(dirname(library), "../package.json"), "utf8"),
  );
  const path = workerPath();
  if (!path.endsWith(`-${version}.mjs`)) {
    throw new Error(
      `maplibre-gl ${version} is installed, but the map asks for ${path}: update MAP_WORKER_URL`,
    );
  }
  const target = join(publicDir, path);
  rmSync(dirname(target), { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(dirname(library), "maplibre-gl-worker.mjs"), target);
  return target;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  console.log(`map-assets: copied ${copyWorker()}`);
}
