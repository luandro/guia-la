import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

/**
 * A phone that used the old cotiju.app opens it from the copy its service
 * worker saved, even after the address serves the new site. The new site's
 * /sw.js has to end that. A small server plays the old site, then the new one,
 * because a browser ties a service worker to one address.
 */

const OLD_WORKER = `
  self.addEventListener("install", (event) => event.waitUntil(
    caches.open("workbox-precache-v2").then((cache) => cache.add("/"))
      .then(() => self.skipWaiting())));
  self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
  self.addEventListener("fetch", (event) => {
    if (event.request.mode === "navigate")
      event.respondWith(caches.match("/").then((page) => page || fetch(event.request)));
  });`;
const OLD_PAGE = `<!doctype html><h1>Old app</h1>
  <script>navigator.serviceWorker.register("/sw.js");</script>`;
const NEW_WORKER = readFileSync(
  join(__dirname, "../../../tools/launch/old-app-sw.js"),
  "utf8",
);

let server: Server;
let origin: string;
let launched = false;

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const worker = request.url === "/sw.js";
    response.writeHead(200, {
      "content-type": worker ? "text/javascript" : "text/html",
      "cache-control": "no-cache",
    });
    if (worker) response.end(launched ? NEW_WORKER : OLD_WORKER);
    else response.end(launched ? "<!doctype html><h1>New site</h1>" : OLD_PAGE);
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("port");
  origin = `http://127.0.0.1:${address.port}`;
});
test.afterAll(() => {
  server.closeAllConnections();
  server.close();
});

test("a phone with the old app's saved copy gets the new site by itself", async ({
  page,
}) => {
  await page.goto(origin);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true);

  launched = true;
  // The saved copy answers first; its own update check then finds the new
  // worker, which clears the copy and reloads the page.
  await page.goto(`${origin}/mare`);
  await expect(page.getByRole("heading", { name: "New site" })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(async () => ({
        saved: await caches.keys(),
        workers: (await navigator.serviceWorker.getRegistrations()).length,
      })),
    )
    .toEqual({ saved: [], workers: 0 });

  // And it stays: the next visit is the new site from the start.
  await page.goto(origin);
  await expect(page.getByRole("heading", { name: "New site" })).toBeVisible();
});
