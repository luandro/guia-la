# Red/green demonstrations (Phase 05, PR 05-9, partial)

Each demonstration plants a deliberate failure, shows the gate step failing, reverts the plant, and shows the gate passing. Run 2026-12-02 in worktree `.worktrees/red-green-demo` (branch off main, nothing committed). Output is trimmed to the decisive lines. No secret value appears anywhere here: the canary is a fake, AWS-shaped string and every excerpt is redacted.

Status: four demonstrations done locally, plus a local gitleaks preview. The CI-gitleaks demo and the TDD pair are pending (see the end).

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

Change: in `apps/app/src/lib/metadata.ts` `languageAlternates`, the loop became `for (const locale of LOCALES.filter((l) => l !== "es"))`, so the `es` hreflang alternate is dropped from every page that calls `languageAlternates` (home, locale lists and place details; the not-found route has no alternates). The `languageAlternates` unit test also requires `es` ([metadata.test.ts:46](../../apps/app/src/lib/metadata.test.ts#L46)). The quoted `pnpm s1` run shows the static export completed and its raw-HTML assertion rejected the missing `es` alternate; it does not run the unit test or typecheck.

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

## 4. Broken error state -> E2E

Local run on 2026-12-11 at `ef7869f`, using Node 24.13.0. CI's E2E job exports the web app before running Playwright; the same commands were run locally: `pnpm export:web && pnpm e2e`.

Change: in `apps/app/src/components/not-found-view.tsx`, the heading rendered `notFound.description` instead of `notFound.title`.

Red (exit 1; excerpt):

```text
$ playwright test -c playwright.e2e.config.ts
Running 12 tests using 1 worker
  ✘   9 [chromium] › apps/app/e2e/journeys.spec.ts:67:1 › unknown route shows the branded not-found with a way out (5.4s)
    Error: expect(locator).toBeVisible() failed
    Locator: getByRole('heading', { name: 'Page not found', level: 1 })
    Expected: visible
    Timeout: 5000ms
    Error: element(s) not found
      71 |   await expect(
      72 |     page.getByRole("heading", { level: 1, name: copy.notFound.title }),
    > 73 |   ).toBeVisible();
         |     ^
  1 failed
  11 passed (24.4s)
[ELIFECYCLE] Command failed with exit code 1.
```

Revert: restored the original file and checked `git diff -- apps/app/src/components/not-found-view.tsx` produced no output. Re-exported and reran the same command.

Green (exit 0; excerpt):

```text
$ playwright test -c playwright.e2e.config.ts
Running 12 tests using 1 worker
  ✓   9 [chromium] › apps/app/e2e/journeys.spec.ts:67:1 › unknown route shows the branded not-found with a way out (519ms)
  12 passed (18.7s)
```

## Pending

- **CI gitleaks demo: pending — after #54 merge.** Section 2b is a local preview only.
- **TDD pair (one behavior, one bug fix): pending the next feature PR.** No fake feature is invented for it; that PR quotes its own red and green runs.
