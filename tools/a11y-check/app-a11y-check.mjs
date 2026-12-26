#!/usr/bin/env node
// Accessibility check for the built app's key exported pages: the root
// locale picker, every locale's places list and one place detail per locale.
// Run axe over each and fail on any serious or critical violation.
//
// Failure classes it catches: (1) an exported page ships an accessibility
// barrier — a control with no accessible name (`button-name`, `link-name`),
// a contrast failure below the WCAG AA floor, and the other rules in
// wcag2a/wcag2aa/wcag21a/wcag21aa; (2) on the places lists, WCAG 2.5.3
// Label-in-Name (axe's label-content-name-mismatch) — an explicit accessible
// name that does not contain the control's visible text as a separated
// string. On web, react-native-web renders the title, category and
// trust-marker Chips as adjacent elements with no whitespace between them,
// so a hand-written aria-label can never contain the concatenated visible
// text; the name must be composed from the children instead. (3) a planned
// page missing from the export; (4) a planned detail page that renders the
// app's not-found screen instead of a place, which would scan a 404 and read
// as a clean detail page. This gate reads the same exported HTML a reviewer
// sees, headlessly, so the regression is caught by CI rather than by a
// screen-reader user.
//
// How it works:
//   1. serves apps/app/dist with the shared tools/story-server module;
//   2. launches the installed Chromium (Playwright), no browser download —
//      the binary in the Playwright cache via PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
//      or the first chromium-* build it finds under ~/.cache/ms-playwright;
//   3. plans the pages (app-a11y-rules.mjs): / (index.html), every
//      /<locale>/places/, one /<locale>/places/<slug> per locale (the first
//      exported slug in sort order) and every /<locale>/privacy; every planned file must exist or
//      the gate fails before launching a browser;
//   4. loads each page once and runs axe with wcag2a/wcag2aa/wcag21a/wcag21aa
//      — one axe run per page, no second pass;
//   5. on list pages only, additionally asserts that every list link's
//      computed accessible name (Playwright's accessible-name assertion)
//      contains the visible title text of the row, and that the links match
//      the exported detail slugs;
//   6. prints <path>: <rule> (<n> nodes) — <help> for serious/critical
//      findings and exits 1 if any exist.
//
// Usage: node tools/a11y-check/app-a11y-check.mjs (pnpm a11y:app)
//   Run pnpm export:web (or pnpm s1) first to produce apps/app/dist.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

import {
  EXPECTED_LOCALES,
  planAppPages,
  isPlaceHref,
  placeLinkCountValid,
  compareSlugs,
  titleNamePattern,
  isNotFoundDetail,
} from "./app-a11y-rules.mjs";

import { startStoryServer } from "../story-server/story-server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const appDist = resolve(repoRoot, "apps/app/dist");

const SERIOUS_IMPACT = new Set(["serious", "critical"]);
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

// --- chromium discovery (no download) -------------------------------------
function findChromium() {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit && existsSync(explicit)) return explicit;

  const cache = join(homedir(), ".cache", "ms-playwright");
  if (!existsSync(cache)) return undefined;
  const builds = readdirSync(cache)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const build of builds) {
    for (const rel of ["chrome-linux64/chrome", "chrome-linux/chrome"]) {
      const candidate = join(cache, build, rel);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

// Find exported detail pages independently of the list being checked.
function detailSlugs(locale) {
  const dir = join(appDist, locale, "places");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(".html") &&
        entry.name !== "index.html",
    )
    .map((entry) => entry.name.slice(0, -5));
}

// The app's not-found heading per locale, read from the same catalogs the
// export is built from (D-14): a detail page that renders +not-found shows
// one of these as its h1.
function notFoundTitles() {
  const dir = resolve(repoRoot, "apps/app/src/i18n/locales");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")))
    .map((catalog) => catalog.notFound?.title)
    .filter((title) => typeof title === "string" && title.trim() !== "");
}

async function run() {
  if (!existsSync(appDist)) {
    console.error(
      `app-a11y: FAIL — no built app at ${appDist} (run pnpm s1 first)`,
    );
    process.exit(2);
  }

  const { pages, withoutDetail } = planAppPages(EXPECTED_LOCALES, detailSlugs);
  const absent = pages.filter(
    (target) => !existsSync(join(appDist, target.file)),
  );
  if (withoutDetail.length || absent.length) {
    for (const locale of withoutDetail) {
      console.error(
        `app-a11y: FAIL — no exported detail page for ${locale} (${locale}/places/*.html)`,
      );
    }
    for (const target of absent) {
      console.error(
        `app-a11y: FAIL — missing page ${target.path} (${target.file})`,
      );
    }
    process.exit(1);
  }

  const notFoundHeadings = notFoundTitles();

  const executablePath = findChromium();
  const { port, close } = await startStoryServer({ root: appDist });
  const origin = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ["--no-sandbox"],
  });

  const findings = [];
  let scanned = 0;
  let named = 0;
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    for (const target of pages) {
      const { locale, path, kind } = target;
      await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });

      // One axe run per page, for every kind: root, list and detail.
      const results = await new AxeBuilder({ page })
        .withTags(AXE_TAGS)
        .analyze();
      scanned += 1;
      for (const violation of results.violations) {
        if (!SERIOUS_IMPACT.has(violation.impact)) continue;
        findings.push({
          path,
          rule: violation.id,
          nodes: violation.nodes.length,
          help: violation.help,
        });
      }

      // A detail page that rendered the not-found screen is not the place
      // the plan promised; its axe result must not count as coverage.
      if (kind === "detail") {
        const h1 = (
          (await page.locator("h1").first().textContent()) ?? ""
        ).trim();
        if (isNotFoundDetail({ h1, notFoundTitles: notFoundHeadings })) {
          findings.push({
            path,
            rule: "detail-not-found",
            nodes: 1,
            help: `detail page rendered the not-found screen (h1 ${JSON.stringify(h1)}); this scan did not cover a place`,
          });
        }
      }

      // The label-in-name and list/export agreement checks are list-page
      // facts; root and detail pages have no places list to inspect.
      if (kind !== "list") continue;

      const list = page.getByTestId("places-list");
      const listCount = await list.count();
      if (listCount !== 1) {
        findings.push({
          path,
          rule: "places-list-container",
          nodes: listCount,
          help: `expected exactly one places-list container; found ${listCount}`,
        });
        continue;
      }
      const allLinks = list.getByRole("link");
      const links = [];
      const linkedSlugs = [];
      for (let i = 0; i < (await allLinks.count()); i += 1) {
        const link = allLinks.nth(i);
        const href = await link.getAttribute("href");
        if (isPlaceHref(href, locale)) {
          links.push(link);
          linkedSlugs.push(
            href.slice(`/${locale}/places/`.length).replace(/\/$/, ""),
          );
        }
      }
      const exported = detailSlugs(locale);
      if (!placeLinkCountValid(links.length, exported.length)) {
        findings.push({
          path,
          rule: "place-link-count",
          nodes: links.length,
          help: `found ${links.length} place links; expected ${exported.length} exported detail pages (at least one required)`,
        });
      }
      const { missing, extra, duplicates } = compareSlugs(
        linkedSlugs,
        exported,
      );
      if (missing.length || extra.length || duplicates.length) {
        findings.push({
          path,
          rule: "place-link-slugs",
          nodes: links.length,
          help: `missing: ${JSON.stringify(missing)}; extra: ${JSON.stringify(extra)}; duplicates: ${JSON.stringify(duplicates)}`,
        });
      }
      for (const link of links) {
        const title = (
          (await link.locator("span").first().textContent()) ?? ""
        ).trim();
        try {
          if (!title) throw new Error("empty title");
          await expect(link).toHaveAccessibleName(titleNamePattern(title), {
            timeout: 1000,
          });
          named += 1;
        } catch {
          findings.push({
            path,
            rule: "accessible-name-missing-title",
            nodes: 1,
            help: `link's accessible name does not contain its visible title ${JSON.stringify(title)}`,
          });
        }
      }
    }
  } finally {
    await browser.close();
    await close();
  }

  if (findings.length > 0) {
    console.error(
      `app-a11y: FAIL — ${findings.length} problem(s) across ${scanned} page(s):`,
    );
    for (const { path, rule, nodes, help } of findings) {
      console.error(`  ${path}: ${rule} (${nodes} nodes) — ${help}`);
    }
    process.exit(1);
  }

  console.log(
    `app-a11y: OK — 0 serious/critical violations across ${scanned} page(s), ${named} place links named`,
  );
}

run().catch((error) => {
  console.error("app-a11y: ERROR —", error?.stack ?? error);
  process.exit(2);
});
