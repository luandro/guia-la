// The old cotiju.app registered a service worker at this address, and phones
// that used it keep opening the old app from the copy it saved. A browser
// checks this file again on each visit, finds this version, and is done with
// the old app: its copies go, and open pages load again from the network.
//
// An address has one service worker, so once the export holds an offline copy
// of the site, its worker takes this one's place and has to clear the old
// app's copies too. Its own names start with "guia-", which are kept here.
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => !name.startsWith("guia-"))
          .map((name) => caches.delete(name)),
      );
      await self.registration.unregister();
      const pages = await self.clients.matchAll({ type: "window" });
      await Promise.allSettled(pages.map((page) => page.navigate(page.url)));
    })(),
  );
});
