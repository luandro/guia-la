# Visual regression policy

The visual gate (`pnpm visual` / `pnpm visual:update`) captures the built
Storybook and the key app pages in the pinned Chromium image and compares
each capture to a committed PNG. The operating details — image digest,
container volumes, failure output, orphan handling — live in
[tools/visual-check/README.md](../../tools/visual-check/README.md). This page
is the policy those runs are held to.

- Suite: `tools/visual-check/visual.spec.ts` (stories),
  `tools/visual-check/pages.spec.ts` (app pages).
- Config: [playwright.visual.config.ts](../../playwright.visual.config.ts).
- Baselines: `tools/visual-check/__screenshots__/` for stories,
  `tools/visual-check/__screenshots__/pages/` for pages.
- Runner: [scripts/visual.sh](../../scripts/visual.sh), which builds
  Storybook, exports the app and runs Playwright inside the pinned image.

## Failure class it catches

A layout or rendering regression that unit tests and axe cannot see: spacing
and size drift, text overflow in a long locale, a flipped preset color, a
missing focus state, a clipped matrix, a page that renders nothing, or a
routed page whose shell/layout changed. One changed pixel above the color
tolerance fails the run, so a 1px padding change on a page component is
caught rather than averaged away.

## Threshold policy

`expect.toHaveScreenshot` uses `threshold: 0.2` and `maxDiffPixels: 0`, for
stories and pages alike.

- `threshold: 0.2` is the per-pixel perceived-color tolerance; glyph-edge
  anti-aliasing is ignored.
- `maxDiffPixels: 0` fails on a single pixel outside that tolerance. A ratio
  would let a 1px padding change on a small element pass unnoticed.

Keep both values. Loosen them only when repeat-run evidence shows noise on
the pinned image and the gap is not a real regression; record that evidence
and the reason in the phase plan that owns the affected baseline set
(`docs/features/phase-03-design-system/plan.md` for stories,
`docs/features/phase-05-tests/plan.md` for pages). Do not raise a threshold
to make a failing PR pass.

## App page coverage

`tools/visual-check/page-targets.mjs` names the captured pages: the root
locale picker (`/`), one places list (`/en/places/`) and one place detail
(`/en/places/praia-da-ponta-norte`). English only, an accepted gap: the story set
renders `en`, `pt-BR` and `de` primitives with story fixture copy, not these
routed pages, so `es`, `fr` and `nl` page text (and locale date formats) can
wrap differently and is not captured here. Adding a locale is one entry in
`page-targets.mjs`; the owner may ask for a long-locale capture.

Pages are captured `fullPage` without overriding any app CSS. The Expo
shell pins `html`/`body`/`#root` to the viewport and page content scrolls
inside a react-native-web `ScrollView`, so the capture helper
(`growViewportToContent`) grows the *viewport* until no vertical scroller
overflows (bounded to 5 growths), then the page is captured. The root page
fits the viewport and is captured untouched at 390×844. The helper fails
loudly, rather than healing, when a scroller that overflows does not reach
the bottom of the viewport (a clipped box), when a scroller still overflows
after growth, or when the document overflows horizontally. Horizontal
scrollers are never expanded. A change below the fold therefore changes the
capture's size or pixels and fails. Adding a page means adding it to that
list together with its readiness marker; a baseline whose target is gone
fails the orphan check.

## Who may write a baseline

Compare mode never writes. `pnpm visual:update` (`--update-snapshots=all`
inside the pinned image) is the only writer, and only a human-approved PR
may run it with a code change that justifies the new pixels.

1. Run `pnpm visual:update` in the pinned image; never with a local
   Playwright or a different image.
2. Review every added or changed PNG beside the code that caused it.
3. **A baseline change needs explicit owner review before merge.** A visual
   diff is evidence of a user-visible change; accepting it silently hides a
   regression. The owner approves the images in the PR, not just the code.
4. Never auto-accept on failure and never edit a PNG by hand. If a failure
   is environmental, fix the environment or record the repeat-run evidence
   above; do not retarget the baseline.

`--update-snapshots` never deletes files. When a story or page target is
removed or renamed, delete its PNG in the same PR; otherwise the orphan check
fails it.

## CI status

The visual job exists in [ci.yml](../../.github/workflows/ci.yml) and runs
`scripts/visual.sh`; making it a required status check is an owner
branch-protection action, not a workflow edit. Until then a visual failure is
visible but not blocking, and this policy does not claim otherwise.
