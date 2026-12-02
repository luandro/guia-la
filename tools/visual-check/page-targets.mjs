// Key app pages captured by the visual gate (phase 05, task 6).
//
// Baselines live under `__screenshots__/pages/`, named by `id`, and the
// expected set is this list — not the export's file tree — so a page that
// silently disappears from the export fails the build instead of quietly
// dropping out of the suite. The origin is shared with
// playwright.visual.config.ts, which serves the export there.
//
// English only: the same screens are already captured per locale by the
// story set (the `--locales` stories render every locale at the primitive
// level), so a per-locale page matrix would multiply PNGs and run time
// without adding a failure class. The page gate exists to catch layout and
// spacing regressions in a real routed page, which is locale-independent.

export const APP_ORIGIN = "http://127.0.0.1:6107";

export const PAGE_TARGETS = [
  { id: "root", path: "/" },
  { id: "en-places-list", path: "/en/places/" },
  { id: "en-place-detail", path: "/en/places/praia-da-ponta-norte" },
];
