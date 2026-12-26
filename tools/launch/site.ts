// Turn the app's static export into what the Worker serves.
import {
  cpSync,
  existsSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { buildWorker } from "../offline/build-sw.mjs";
import { redirectsFile } from "./old-app.ts";
import type { LaunchEnv } from "./worker-config.ts";

/**
 * Response headers for site files. The Worker sets its own on /v1/*. File
 * names under /_expo/static/ carry a content hash, so they never change.
 */
export function headersFile(env: LaunchEnv): string {
  return [
    "/*",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Content-Security-Policy: frame-ancestors 'none'",
    // The test site shows made-up content: keep it out of search results.
    ...(env === "live" ? [] : ["  X-Robots-Tag: noindex"]),
    "",
    "/_expo/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
  ].join("\n");
}

/**
 * Copy the export to `siteDir`, without the pages Expo writes for its own
 * router (the literal "[locale]" templates, the "(widgets)" copies and the
 * route list), and add what Cloudflare looks for (the 404 page, headers and
 * redirects) and the worker that keeps the guide on phones.
 */
export function prepareSite(
  exportDir: string,
  siteDir: string,
  env: LaunchEnv,
): void {
  if (!existsSync(join(exportDir, "index.html"))) {
    throw new Error(`no site at ${exportDir}: run pnpm export:web first`);
  }
  rmSync(siteDir, { recursive: true, force: true });
  cpSync(exportDir, siteDir, { recursive: true });
  for (const entry of readdirSync(siteDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (
      // Not under _expo/: a route's code there is named after the route too.
      (entry.name.startsWith("[") &&
        !entry.parentPath.startsWith(join(siteDir, "_expo"))) ||
      entry.name === "(widgets)" ||
      entry.name === "_sitemap.html" ||
      entry.name === ".routes.json"
    ) {
      rmSync(join(entry.parentPath, entry.name), {
        recursive: true,
        force: true,
      });
    }
  }
  const notFound = join(siteDir, "+not-found.html");
  if (existsSync(notFound)) {
    cpSync(notFound, join(siteDir, "404.html"));
    rmSync(notFound);
  }
  writeFileSync(join(siteDir, "_headers"), headersFile(env));
  writeFileSync(join(siteDir, "_redirects"), redirectsFile());
  // Last: the offline worker lists the files that visitors can really get,
  // with the photos and without the pages removed above.
  buildWorker(siteDir);
}
