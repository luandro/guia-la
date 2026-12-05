# Red/green demonstrations (Phase 05, PR 05-9, partial)

Each demonstration plants a deliberate failure, shows the gate step failing, reverts the plant, and shows the gate passing. Run 2026-12-02 in worktree `.worktrees/red-green-demo` (branch off main, nothing committed). Output is trimmed to the decisive lines. No secret value appears anywhere here: the canary is a fake, AWS-shaped string and every excerpt is redacted.

Status: 3 of 4 demonstrations done locally, plus a local gitleaks preview. The E2E and CI-gitleaks demos and the TDD pair are pending (see the end).

## 1. Type error -> `pnpm typecheck`

Command: `pnpm typecheck`

Change: in `apps/app/src/lib/html-lang.ts` line 13, `: "en"` became `: 42` (return type is `Locale`).

Red (exit 1, fails in the `apps/app typecheck` step):

```text
$ pnpm -r typecheck
apps/app typecheck: src/lib/html-lang.ts(13,50): error TS2322: Type '42' is not assignable to type '"en" | "pt-BR" | "es" | "fr" | "nl" | "de"'.
apps/app typecheck: Failed
ELIFECYCLE Command failed with exit code 1.
```

Revert: `git checkout -- apps/app/src/lib/html-lang.ts`.

Green:

```text
$ pnpm -r typecheck
apps/app typecheck: Done
apps/storybook typecheck: Done
packages/testing typecheck: Done
```

## 2. Canary -> `pnpm bundle:scan`

Command: `pnpm export:web && pnpm bundle:scan`

Change: created `apps/app/public/canary-demo.js` holding a fake AWS-access-key-shaped string (`AKIA` + 16 upper-case characters, assembled at run time, not a real key). `public/` is source that Expo copies into `apps/app/dist`; `dist/` itself is write-guarded by a repo hook, so the plant went in through the source path. Re-exported, then scanned.

Red (exit 1; names file, line, column and rule, never the value):

```text
$ node tools/bundle-scan/bundle-scan.mjs
canary-demo.js:1:18 aws-access-key
bundle-scan: FAIL — 1 finding(s) across 63 text file(s), 0 forbidden file(s), 20 binary file(s) skipped
```

Revert: deleted `apps/app/public/canary-demo.js`, re-exported.

Green:

```text
bundle-scan: OK — 0 findings across 62 file(s), 20 binary file(s) skipped
```

### 2b. gitleaks, local preview only

CI wiring for gitleaks is task 05-7, PR #54, and is **unmerged**. This is a local run of the same binary (gitleaks 8.30.1, `/usr/local/bin/gitleaks`) on a throwaway git repository under the session scratchpad, not on this repo, so it previews the CI step and does not prove it.

Command: `gitleaks dir . --redact --no-banner --no-color -v`

Change: `src/config.js` with `const cfg = { awsKey: "<fake AKIA-shaped canary>" };`.

Red (exit 1):

```text
Finding:     REDACTED
Secret:      REDACTED
RuleID:      aws-access-token
Entropy:     4.121928
File:        src/config.js
Line:        1
WRN leaks found: 1
```

Revert: the line became `process.env.AWS_KEY`. Green (exit 0):

```text
INF scanned ~45 bytes (45 bytes) in 6.94ms
INF no leaks found
```

## 3. OG/hreflang regression -> `pnpm s1`

Command: `pnpm s1` (`pnpm export:web && ./scripts/s1-assert.sh cotijuba`, static export, no preview).

Change: in `apps/app/src/lib/metadata.ts` `languageAlternates`, the loop became `for (const locale of LOCALES.filter((l) => l !== "es"))`, so the `es` hreflang alternate is dropped from every page. Typecheck still passes; only the raw-HTML assertion catches it.

Red (exit 1):

```text
Exported: dist
s1-assert: FAIL — apps/app/dist/index.html: no hreflang for es
```

Revert: `git checkout -- apps/app/src/lib/metadata.ts`.

Green:

```text
s1-cluster: OK — 49 journey pages (og form + og:image, hreflang cluster + reciprocity, per-locale <html lang>, full list links, exactly one h1 per page)
s1-assert: OK — 49 journey pages checked against packages/fixtures/cotijuba/places.json (title, og:title, og:description, og:locale, 6 hreflang each); 53 HTML files total in apps/app/dist
```

## 4. Pending

- **Broken error state -> E2E: pending — after #55 merge.** The E2E suite is not on main. A **local run on branch `e2e-reports`** (not this branch, not CI) exists. Plant: the not-found heading rendered `notFound.description` instead of `notFound.title`, reverted afterwards. Red excerpt:

```text
# deliberately broken error state: not-found heading renders notFound.description instead of notFound.title (reverted afterwards)
# command: pnpm export:web && pnpm e2e
$ playwright test -c playwright.e2e.config.ts
Running 11 tests using 1 worker
  ✓   1 [chromium] › apps/app/e2e/backend-down.spec.ts:33:1 › backend down: the list is useful within the 5 s budget (434ms)
  ✓   2 [chromium] › apps/app/e2e/backend-down.spec.ts:45:1 › offline after load: content stays and the offline hint appears (497ms)
  ✓   3 [chromium] › apps/app/e2e/backend-down.spec.ts:60:1 › hanging load: no unbounded spinner within the 8 s deadline (158ms)
  ✓   4 [chromium] › apps/app/e2e/journeys.spec.ts:7:1 › runs in the destination's zone (381ms)
  ✓   5 [chromium] › apps/app/e2e/journeys.spec.ts:15:1 › home: language picker links every locale list (494ms)
  ✓   6 [chromium] › apps/app/e2e/journeys.spec.ts:26:1 › home to list to detail and back (1.4s)
  ✓   7 [chromium] › apps/app/e2e/journeys.spec.ts:55:1 › every locale list renders all fixture places (1.4s)
  ✘   8 [chromium] › apps/app/e2e/journeys.spec.ts:65:1 › unknown route shows the branded not-found with a way out (5.3s)
  ✓   9 [chromium-no-js] › apps/app/e2e/no-js.spec.ts:9:1 › home: title and every locale link in raw HTML (222ms)
  ✓  10 [chromium-no-js] › apps/app/e2e/no-js.spec.ts:17:1 › list: every place name and detail link in raw HTML (217ms)
  ✓  11 [chromium-no-js] › apps/app/e2e/no-js.spec.ts:28:1 › detail: name and summary in raw HTML (115ms)
  1) [chromium] › apps/app/e2e/journeys.spec.ts:65:1 › unknown route shows the branded not-found with a way out 
    Error: expect(locator).toBeVisible() failed
    Locator: getByRole('heading', { name: 'Page not found', level: 1 })
    Expected: visible
    Timeout: 5000ms
    Error: element(s) not found
    Call log:
      - Expect "toBeVisible" getByRole('heading', { name: 'Page not found', level: 1 }) with timeout 5000ms
      - waiting for getByRole('heading', { name: 'Page not found', level: 1 })
      69 |   await expect(
      70 |     page.getByRole("heading", { level: 1, name: copy.notFound.title }),
    > 71 |   ).toBeVisible();
         |     ^
      72 |   await expect(page.getByText(copy.notFound.description)).toBeVisible();
      73 |   await page.getByText(copy.notFound.back).click();
      74 |   await expect(page).toHaveURL(/\/$/);
    Error Context: test-results/e2e/journeys-unknown-route-sho-c5fa2-ed-not-found-with-a-way-out-chromium/error-context.md
```

  Re-run on main and add the green run and CI evidence after #55 merges.
- **CI gitleaks demo: pending — after #54 merge.** Section 2b is a local preview only.
- **TDD pair (one behavior, one bug fix): pending the next feature PR.** No fake feature is invented for it; that PR quotes its own red and green runs.
