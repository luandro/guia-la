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
//      accessible name (Playwright's role/aria snapshot) contains the visible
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

// --- page enumeration -----------------------------------------------------
// The static export puts the real pages at <locale>/places/index.html; the
// dynamic-route template lives at [locale]/places.html and has no rows, so
// only directories with a real places/index.html are scanned.
function placePages() {
  return readdirSync(appDist, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(join(appDist, entry.name, "places", "index.html")),
    )
    .map((entry) => ({
      locale: entry.name,
      path: `/${entry.name}/places/`,
    }))
    .sort((a, b) => a.locale.localeCompare(b.locale));
}

// Playwright's aria snapshot's first line looks like `- link "<name>":`; the
// quoted name is the computed accessible name (no aria-label => composed
// from children). A link with no name has no quoted segment.
function accessibleName(snapshot) {
  const firstLine = snapshot.split("\n")[0] ?? "";
  const match = firstLine.match(/^-\s+link\s+"([^"]*)"/);
  return match ? match[1] : "";
}

async function run() {
  if (!existsSync(appDist)) {
    console.error(
      `app-a11y: FAIL — no built app at ${appDist} (run pnpm s1 first)`,
    );
    process.exit(2);
  }

  const pages = placePages();
  if (pages.length === 0) {
    console.error(
      `app-a11y: FAIL — no exported places pages in ${appDist} (run pnpm s1 first)`,
    );
    process.exit(2);
  }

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
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    for (const { path } of pages) {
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

      // Every list row is an anchor; assert its accessible name contains the
      // visible title text (the first span, in sight order).
      const links = page.getByRole("link");
      const count = await links.count();
      for (let i = 0; i < count; i += 1) {
        const link = links.nth(i);
        const name = accessibleName(await link.ariaSnapshot());
        const title = (
          (await link.locator("span").first().textContent()) ?? ""
        ).trim();
        if (!title || !name.includes(title)) {
          findings.push({
            path,
            rule: "accessible-name-missing-title",
            nodes: 1,
            help: `link has accessible name ${JSON.stringify(name)} that omits its visible title ${JSON.stringify(title)}`,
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
    `app-a11y: OK — 0 serious/critical violations across ${scanned} page(s)`,
  );
}

run().catch((error) => {
  console.error("app-a11y: ERROR —", error?.stack ?? error);
  process.exit(2);
});
