#!/usr/bin/env node
// Accessibility check for the built app's places-list pages: run axe over
// every exported locale and fail on any serious or critical violation.
//
// Failure class it catches: WCAG 2.5.3 Label-in-Name (axe's
// label-content-name-mismatch) — an explicit accessible name that does not
// contain the control's visible text as a separated string. On web,
// react-native-web renders the title, category and trust-marker Chips as
// adjacent elements with no whitespace between them, so a hand-written
// aria-label can never contain the concatenated visible text; the name must
// be composed from the children instead. This gate reads the same exported
// HTML a reviewer sees, headlessly, so the regression is caught by CI rather
// than by a screen-reader user.
//
// How it works:
//   1. serves apps/app/dist with the shared tools/story-server module;
//   2. launches the installed Chromium (Playwright), no browser download —
//      the binary in the Playwright cache via PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
//      or the first chromium-* build it finds under ~/.cache/ms-playwright;
//   3. loads every <locale>/places/index.html in the export and runs axe with
//      wcag2a/wcag2aa/wcag21a/wcag21aa;
//   4. additionally asserts, per page, that every list link's computed
//      accessible name (Playwright's accessible-name assertion) contains the visible
//      title text of the row;
//   5. prints <path>: <rule> (<n> nodes) — <help> for serious/critical
//      findings and exits 1 if any exist.
//
// Usage: node tools/a11y-check/app-a11y-check.mjs (pnpm a11y:app)
//   Run pnpm s1 first to produce apps/app/dist.

import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

import {
  EXPECTED_LOCALES,
  missingLocalePages,
  isPlaceHref,
  placeLinkCountValid,
  compareSlugs,
  titleNamePattern,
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
  return readdirSync(join(appDist, locale, "places"), {
    withFileTypes: true,
  })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(".html") &&
        entry.name !== "index.html",
    )
    .map((entry) => entry.name.slice(0, -5));
}

async function run() {
  if (!existsSync(appDist)) {
    console.error(
      `app-a11y: FAIL — no built app at ${appDist} (run pnpm s1 first)`,
    );
    process.exit(2);
  }

  const missing = missingLocalePages(
    EXPECTED_LOCALES,
    EXPECTED_LOCALES.filter((locale) =>
      existsSync(join(appDist, locale, "places", "index.html")),
    ),
  );
  if (missing.length) {
    for (const locale of missing) {
      console.error(
        `app-a11y: FAIL — missing page ${join(appDist, locale, "places", "index.html")}`,
      );
    }
    process.exit(1);
  }
  const pages = EXPECTED_LOCALES.map((locale) => ({
    locale,
    path: `/${locale}/places/`,
  }));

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
    for (const { locale, path } of pages) {
      await page.goto(`${origin}${path}`, { waitUntil: "networkidle" });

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
