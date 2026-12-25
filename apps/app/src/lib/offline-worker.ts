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
    } catch (error) {
      console.warn("The guide is not kept for offline use:", error);
    }
  };
  if (document.readyState === "complete") void start();
  else window.addEventListener("load", () => void start(), { once: true });
}
