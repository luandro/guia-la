#!/usr/bin/env node
// Writes the offline worker into a finished web export (launch unit L-3).
//
// Usage: node tools/offline/build-sw.mjs [dist]   (default apps/app/dist)
//
// Runs after `expo export -p web`. It lists what the export holds, so the
// worker saves exactly the files that shipped:
//   dist/sw.js         the worker, with its list of files and a version
//   dist/offline.json  what "Save for offline" adds: map library and photos
//
// Fails (exit 1) when the export is missing or holds no language pages: a
// worker with an empty list would tell visitors the guide is saved when it
// is not.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];

/** Every file under `dir`, as "a/b.c", sorted. */
function files(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      relative(dir, join(entry.parentPath, entry.name)).replaceAll("\\", "/"),
    )
    .sort();
}

/** The address a visitor opens for an exported page, or null for a template. */
export function pagePath(file) {
  if (!file.endsWith(".html")) return null;
  if (/[[(+]/.test(file) || file.startsWith("_")) return null;
  const path = file.replace(/(?:^|\/)index\.html$/, "").replace(/\.html$/, "");
  return `/${path}`;
}

/**
 * The map's code, about a third of all the site's. Its stylesheet stays with
 * the app's files: every page links it, and a missing one holds up drawing.
 */
const isMapLibrary = (file, dist) =>
  /\.m?js$/.test(file) &&
  (file.startsWith("map/") ||
    readFileSync(join(dist, file), "utf8").includes("maplibregl-"));

export function planOffline(dist) {
  const all = files(dist);
  const pages = Object.fromEntries(LOCALES.map((locale) => [locale, []]));
  for (const file of all) {
    const path = pagePath(file);
    const locale = path?.split("/")[1];
    if (locale && Object.hasOwn(pages, locale)) pages[locale].push(path);
  }
  const assets = all.filter((file) =>
    /^(?:_expo\/static|assets|map)\//.test(file),
  );
  const map = assets.filter((file) => isMapLibrary(file, dist));
  const url = (file) => `/${file}`;
  return {
    core: assets
      .filter((file) => !map.includes(file) && !file.endsWith(".map"))
      .map(url),
    map: map.filter((file) => !file.endsWith(".map")).map(url),
    photos: all.filter((file) => file.startsWith("photos/")).map(url),
    pages,
    version: createHash("sha256")
      .update(
        all
          .filter((file) => file !== "sw.js" && file !== "offline.json")
          .map(
            (file) =>
              `${file} ${createHash("sha256")
                .update(readFileSync(join(dist, file)))
                .digest("hex")}`,
          )
          .join("\n"),
      )
      .digest("hex")
      .slice(0, 12),
  };
}

export function buildWorker(dist) {
  if (!existsSync(join(dist, "index.html"))) {
    throw new Error(`no web export at ${dist} (run the export first)`);
  }
  const plan = planOffline(dist);
  const empty = LOCALES.filter((locale) => plan.pages[locale].length === 0);
  if (empty.length > 0) {
    throw new Error(`the export has no pages for: ${empty.join(", ")}`);
  }
  const { core, map, photos, pages, version } = plan;
  // A photo can be replaced under the same name, so each has a fingerprint.
  const photoVersions = Object.fromEntries(
    photos.map((path) => [
      path,
      createHash("sha256")
        .update(readFileSync(join(dist, path)))
        .digest("hex")
        .slice(0, 12),
    ]),
  );
  const source = readFileSync(join(here, "sw.js"), "utf8");
  const build = JSON.stringify({
    version,
    core,
    pages,
    map,
    photos,
    photoVersions,
  });
  writeFileSync(
    join(dist, "sw.js"),
    `self.__GUIA_BUILD__ = ${build};\n${source}`,
  );
  writeFileSync(
    join(dist, "offline.json"),
    `${JSON.stringify({ version, map, photos, photoVersions })}\n`,
  );
  return plan;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const dist = resolve(process.argv[2] ?? join(here, "../../apps/app/dist"));
  try {
    const plan = buildWorker(dist);
    const count = Object.values(plan.pages).flat().length;
    console.log(
      `offline: OK, version ${plan.version}: ${plan.core.length} app files, ${count} pages, ${plan.map.length} map files, ${plan.photos.length} photos`,
    );
  } catch (error) {
    console.error(`offline: FAIL, ${error.message}`);
    process.exit(1);
  }
}
