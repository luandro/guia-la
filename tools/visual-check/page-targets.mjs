// Key app pages captured by the visual gate (phase 05, task 6).
//
// Baselines live under `__screenshots__/pages/`, named by `id`, and the
// expected set is this list — not the export's file tree — so a page that
// silently disappears from the export fails the build instead of quietly
// dropping out of the suite. The origin is shared with
// playwright.visual.config.ts, which serves the export there.
//
// English only, an accepted gap: the story set renders en, pt-BR and de
// primitives with story fixture copy, not these routed pages, so es, fr and
// nl page text (and locale date formats) can wrap differently and is not
// captured here. Adding a locale is one entry in this list.

export const APP_ORIGIN = "http://127.0.0.1:6107";

// `readySelector` is a page-specific element that only exists once the
// screen has rendered, and `heading` is the expected h1. The pages are
// pre-rendered in the export, but the app hydrates and the navigator mounts
// after load, so these checks wait for that and prove the capture is the
// intended page rather than a half-ready shell; a page that stops rendering
// fails loudly instead of timing out silently. English is the only language captured (see above).
export const PAGE_TARGETS = [
  {
    id: "root",
    path: "/",
    readySelector: 'a[href="/en/places"]',
    heading: "Choose your language",
  },
  {
    id: "en-places-list",
    path: "/en/places/",
    readySelector: '[data-testid="places-list"]',
    heading: "Places in Cotijuba",
  },
  {
    id: "en-place-detail",
    path: "/en/places/praia-da-ponta-norte",
    readySelector: 'a[href="/en/places"]',
    heading: "Ponta Norte Beach",
  },
];
