# Visual diff baselines

`pnpm visual` screenshots every story in the built Storybook **and the key
app pages from the static export** on Chromium, then compares each capture to
its committed PNG in `__screenshots__/`. Story baselines are named by story
id; page baselines live under `__screenshots__/pages/` and are named by page
id. A failure points at the story or page. The threshold and update policy
below also lives in [docs/quality/visual.md](../../docs/quality/visual.md).

## Failure class it catches

A visual regression that unit tests and axe cannot see: a primitive changes
size or spacing, text overflows or truncates in a long locale, a preset's
colors flip, a focus state disappears, or tall matrices get clipped. It also
fails a story that renders nothing — the same render check the a11y gate
uses (`tools/a11y-check/story-render.mjs`) runs before the screenshot, so a
crashed or empty story cannot silently produce a blank baseline. The page
tests add the routed-page layer: a padding or layout change on the root
picker, the places list or a place detail is caught by a real page document,
not only by a component story.

This is a local gate that also runs in CI: the `visual` job in
`.github/workflows/ci.yml` calls `scripts/visual.sh` with the same pinned
image. Making it a required status check is an owner branch-protection
action, not a workflow change.

## App pages

`tools/visual-check/page-targets.mjs` names the captured pages (root
`/`, `/en/places/`, `/en/places/praia-da-ponta-norte`), the origin the
export is served from, and each page's readiness marker (a selector plus its
expected `h1`, so a page that stops rendering fails loudly instead of
capturing the empty shell). `scripts/visual.sh` runs `pnpm export:web` before
Playwright, and `playwright.visual.config.ts` serves `apps/app/dist` beside
the Storybook. The expected page set is that list, not the export's file
tree: a page that disappears from the export fails instead of silently
losing its baseline. English only, an accepted gap: the story set renders `en`, `pt-BR` and `de`
primitives with story fixture copy, not the routed pages, so `es`, `fr` and
`nl` page text and date formats are not captured here (see
`docs/quality/visual.md`). The static server resolves
an extensionless route to its exported `<route>.html`, as the production
host does.

Pages are captured `fullPage` after
`expandPageForFullPageCapture` (in `capture.mjs`) unrolls the viewport-sized
shell: Expo's `ScrollViewStyleReset` pins `html`, `body` and `#root` to the
viewport with `body` overflow hidden, and each page scrolls inside a
react-native-web `ScrollView`. Without that step the capture stops at the
first 390×844 viewport and a change below the fold would produce an
identical PNG. The helper finds scroll containers by computed overflow (not
a hashed atomic class), marks them and their ancestors up to `#root`, sets
`height: auto`/`overflow: visible` (with `min-height: 100vh` so shorter
pages are unchanged), and fails the test if the expanded layout overflows
horizontally. A change below the fold therefore fails.

## Why the container is mandatory

Fonts, Skia, anti-aliasing and fallback glyphs differ between hosts. The run
happens only in
`mcr.microsoft.com/playwright:v1.65.1-noble@sha256:766137e2d9caad4744187e53cdc89320ba6f2eb57cff097374020944b44dd0a9`
(`linux/amd64`, pinned by digest), with one worker, no retries, a 390×844
viewport at DPR 1, reduced motion, light color scheme, `en-US`, `UTC`, hidden
scrollbars and the mouse parked at 0,0. Font loading and image decoding are
awaited before each capture. A bundled webfont alone would not remove the
host-level rendering differences.

`scripts/visual.sh` builds Storybook and runs Playwright inside that image.
`node_modules` lives in named Docker volumes owned by the host uid:gid, so
the container's native binaries never mix with the host's and written files
are not root-owned. Volume names include a short hash of the repo path, so
two worktrees running at once do not share and relink the same trees.

## Threshold policy

`expect.toHaveScreenshot` uses `threshold: 0.2` and `maxDiffPixels: 0`.

- `threshold: 0.2` is the per-pixel color-difference tolerance (Playwright
  compares perceived color, 0 to 1): small anti-aliasing differences at
  glyph edges are ignored.
- `maxDiffPixels: 0` means that even one pixel above that tolerance fails.
  A ratio would let a 1px padding change on a small primitive pass unnoticed
  because the changed fraction of the image is tiny.

The thresholds are deliberately strict. Loosen them only with recorded
evidence of noise from repeat runs; that evidence and the reason belong in
the phase's plan (`docs/features/phase-03-design-system/plan.md` for the
stories, `docs/features/phase-05-tests/plan.md` for the pages). Baselines are
plain git files, not LFS.

## Reading a failure

`pnpm visual` runs with `--update-snapshots=none`, so in compare mode a
missing baseline fails too. `pnpm visual:update` writes a missing baseline
and passes. Playwright writes the actual and diff images under
`test-results/visual/` (gitignored):

- `…-actual.png` is what the container rendered;
- `…-diff.png` highlights pixels outside the tolerance.

Open the actual image next to the committed PNG in `__screenshots__/` (or
`__screenshots__/pages/`) to see what moved. The test output names the story
or page id and reports the pixel count.

## Orphan baselines

The `baseline set matches the story set` test runs in both compare and update
modes. It names every `*.png` in `__screenshots__/` whose story id is missing
from the built Storybook index — an orphaned or undiscovered story would
otherwise have its committed baseline go unchecked. A story that is present
but has no baseline already fails in that story's own test, so only the orphan
direction needs this check. `page baseline set matches the page target set`
does the same for `__screenshots__/pages/` against
`tools/visual-check/page-targets.mjs`.

`--update-snapshots` never deletes files. When a story or page target is
removed or renamed, delete its old PNG from
`tools/visual-check/__screenshots__/` by hand in the same PR;
`pnpm visual:update` will not do it for you.

## Updating baselines

1. Run `pnpm visual:update` (the only writer; it passes
   `--update-snapshots=all` inside the pinned container).
2. Review the changed PNGs in `__screenshots__/` as part of the PR, together
   with the code change that caused them.
3. The owner approves the visual change before the PR merges.

Never regenerate baselines with a locally installed Playwright or a different
image: the resulting PNGs would encode that host's rendering, not the
pinned one.
