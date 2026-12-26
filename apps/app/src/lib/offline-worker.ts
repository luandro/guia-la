import type { Locale } from "@guia-la/core";

/**
 * Keeps the guide's text on the phone after one visit (D-30 (f), web only).
 * tools/offline writes /sw.js into the export; a build without it, such as
 * the development server, has nothing to register and stays as it is.
 *
 * It waits until the page has finished loading, so saving never competes
 * with what the visitor came to read.
 */
export function keepPagesOffline(locale: Locale): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  const start = async () => {
    try {
      await navigator.serviceWorker.register("/sw.js");
      const { active } = await navigator.serviceWorker.ready;
      active?.postMessage({ type: "save-pages", locale });
      await inCharge();
      keepShownPhotos();
      await keepAnswers(locale);
    } catch (error) {
      console.warn("The guide is not kept for offline use:", error);
    }
  };
  if (document.readyState === "complete") void start();
  else window.addEventListener("load", () => void start(), { once: true });
}

/** On a first visit the worker takes charge of the page a little later. */
function inCharge(): Promise<void> {
  const { serviceWorker } = navigator;
  if (serviceWorker.controller) return Promise.resolve();
  return new Promise((resolve) =>
    serviceWorker.addEventListener("controllerchange", () => resolve(), {
      once: true,
    }),
  );
}

/**
 * On a first visit the page's photos arrive before the worker does. Asking
 * again takes them from the browser's own store and lets the worker keep them.
 */
function keepShownPhotos(): void {
  for (const image of document.querySelectorAll("img")) {
    const { src, naturalWidth } = image;
    if (!src.startsWith(`${location.origin}/photos/`)) continue;
    const keep = () => {
      void fetch(src, { cache: "force-cache" }).catch(() => {});
    };
    // A width means it has loaded. One that is on its way, or that waits to
    // be scrolled to, is kept when it arrives.
    if (naturalWidth > 0) keep();
    else image.addEventListener("load", keep, { once: true });
  }
}

const asked = new Set<Locale>();

/**
 * Boats, tides and services come from the API, not with the pages. Asking for
 * them once lets the worker keep the answers for a screen that the visitor
 * first opens without signal.
 */
async function keepAnswers(locale: Locale): Promise<void> {
  if (asked.has(locale)) return;
  asked.add(locale);
  // Loaded here, so that the places pages don't start with the API's code.
  const api = await import("@/data/api");
  if (!api.hasApi()) return;
  const answers = await Promise.allSettled([
    api.readBoatSchedules(),
    api.readTides(),
    api.listLocalServices(locale),
  ]);
  // Without a signal just now: the next screen tries again.
  if (answers.some(({ status }) => status === "rejected")) asked.delete(locale);
}
