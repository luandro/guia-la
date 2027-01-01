// node qa.mjs <worktree> <outDir> <sha> <278|now>
import http from "node:http";
import https from "node:https";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const [, , wt, out, sha, which] = process.argv;
const { chromium, devices } = createRequire(wt + "/package.json")(
  "@playwright/test",
);
mkdirSync(out, { recursive: true });
const SITE = "https://guia-la-test.mangadl.workers.dev";
const log = [];
const say = (o) => {
  const l = typeof o === "string" ? o : JSON.stringify(o);
  log.push(l);
  console.log(l);
};
const build = async () =>
  await (await fetch(SITE + "/v1/meta/build", { cache: "no-store" })).json();
const b0 = await build();
say({ served: b0.data.commit, wanted: sha, at: b0.meta.generated_at });
if (b0.data.commit !== sha) {
  say("WRONG COMMIT");
  process.exit(1);
}
const api = await (
  await fetch(SITE + "/v1/destinations/cotijuba/tides?details=1")
).json();
say({ api: api.data ?? api });
const plain = await (
  await fetch(SITE + "/v1/destinations/cotijuba/tides")
).json();
say({ plainHasNextDay: "next_day_tide" in (plain.data ?? {}) });
const browser = await chromium.launch({ channel: "chrome" });
const phone = { ...devices["Pixel 7"] },
  desktop = { viewport: { width: 1280, height: 800 } };
const text = async (p) =>
  (await p.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 900);
async function shot(name, opt, loc, clock, scheme = "light") {
  const c = await browser.newContext({
    ...opt,
    serviceWorkers: "block",
    timezoneId: "America/Belem",
    colorScheme: scheme,
  });
  const p = await c.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  // Only the API's statement of the time is moved; everything else is the site's own.
  if (clock)
    await p.route("**/v1/meta/build", (r) =>
      // The API's answer of a moment ago, with only its time changed. Asking
      // again from here took over 5 s, the app's own limit.
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...b0,
          meta: { ...b0.meta, generated_at: clock },
        }),
      }),
    );
  await p.goto(SITE + "/" + loc + "/widgets/tides", {
    waitUntil: "networkidle",
  });
  const band = p.getByTestId("next-tide");
  const bandShown = await band
    .waitFor({ timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  if (!bandShown) say("NO NEXT-TIDE BAND in " + name);
  await p.waitForTimeout(1000);
  // The line can sit under the fold or the menu bar: bring it to the middle.
  if (which === "now")
    await p
      .locator('[data-testid="tide-now"]')
      .first()
      .evaluate((e) => e.scrollIntoView({ block: "center" }), null, {
        timeout: 5_000,
      })
      .catch(() => say("NO NOW LINE in " + name));
  await p.screenshot({ path: out + "/" + name + ".png", fullPage: true });
  const now = await p.locator('[data-testid="tide-now"]').allInnerTexts();
  say({
    shot: name,
    clock: clock ?? "real",
    nowLine: now.map((t) => t.replace(/\n+/g, " ")),
    errors,
    text: await text(p),
  });
  await p.unrouteAll({ behavior: "ignoreErrors" });
  await c.close();
}
const day = api.data?.local_date ?? "2027-01-01";
const at = (t) => new Date(day + "T" + t + ":00-03:00").toISOString();
if (which === "278") {
  for (const [n, o] of [
    ["phone", phone],
    ["desktop", desktop],
  ])
    for (const l of ["en", "pt-BR"]) {
      await shot(n + "-" + l + "-real", o, l);
      await shot(n + "-" + l + "-after-last", o, l, at("23:50"));
    }
  await shot("phone-de-after-last", phone, "de", at("23:50"));
} else {
  const pts = (api.data?.points ?? []).map((p) => p.local_time);
  await shot("phone-pt-BR-real", phone, "pt-BR");
  await shot("desktop-en-real", desktop, "en");
  for (const [n, t] of [
    ["before-first", "00:20"],
    ["rising", "14:00"],
    ["falling", "20:00"],
    ["exact", pts[1] ?? "11:04"],
    ["after-last", "23:50"],
  ])
    await shot("phone-en-" + n, phone, "en", at(t));
  for (const l of ["pt-BR", "es", "fr", "nl", "de"])
    await shot("phone-" + l + "-rising", phone, l, at("14:00"));
  await shot(
    "small-de-rising",
    { ...phone, viewport: { width: 320, height: 640 } },
    "de",
    at("14:00"),
  );
  await shot("phone-en-dark", phone, "en", at("14:00"), "dark");
  await shot("desktop-pt-BR-rising", desktop, "pt-BR", at("14:00"));
}
// Offline and stalled: through a small local proxy in front of the staging site.
let mode = "ok",
  old = false,
  asked = [];
const swText = await (await fetch(SITE + "/sw.js")).text();
const oldSw =
  swText.slice(0, swText.indexOf("\n") + 1) +
  readFileSync(wt + "/tools/offline/fixtures/previous-sw.js", "utf8");
http
  .createServer((q, r) => {
    const path = q.url.split("?")[0];
    if (path === "/sw.js" && old) {
      r.writeHead(200, {
        "content-type": "text/javascript",
        "cache-control": "no-cache",
      });
      return r.end(oldSw);
    }
    if (path.endsWith("/tides") && path.startsWith("/v1/")) {
      asked.push(q.url);
      if (mode === "stall") return;
    }
    const u = https.request(
      SITE + q.url,
      { method: q.method, headers: { ...q.headers, host: new URL(SITE).host } },
      (x) => {
        r.writeHead(x.statusCode, {
          ...x.headers,
          ...(path.endsWith("/tides") && {
            "cache-control": "public, max-age=0",
          }),
        });
        x.pipe(r);
      },
    );
    u.on("error", () => r.destroy());
    q.pipe(u);
  })
  .listen(8799, "127.0.0.1");
const P = "http://127.0.0.1:8799";
async function saved(name, opt, { previous, how, hide }) {
  old = previous;
  mode = "ok";
  const c = await browser.newContext({
    ...opt,
    serviceWorkers: "allow",
    timezoneId: "America/Belem",
  });
  const p = await c.newPage();
  await p.goto(P + "/en/widgets/tides", { waitUntil: "networkidle" });
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload({ waitUntil: "networkidle" });
  const kept = await p.evaluate(async (previous) => {
    if (previous) await (await fetch("/v1/destinations/cotijuba/tides")).text();
    await new Promise((r) => setTimeout(r, 800));
    const cache = await caches.open("guia-data-v1");
    if (previous)
      for (const k of await cache.keys())
        if (k.url.includes("/tides?")) await cache.delete(k);
    return {
      controlled: !!navigator.serviceWorker.controller,
      tides: (await cache.keys())
        .map((k) => k.url)
        .filter((u) => u.includes("/tides")),
    };
  }, previous);
  // Without the page itself saved, the worker opens the language list instead.
  await p.waitForFunction(
    () => caches.match("/en/widgets/tides").then(Boolean),
    null,
    { timeout: 30_000, polling: 250 },
  );
  if (hide)
    await p.addInitScript(() => {
      CacheStorage.prototype.match = () => Promise.resolve(undefined);
    });
  asked = [];
  if (how === "offline") await c.setOffline(true);
  else mode = "stall";
  const t0 = Date.now();
  await p.goto(P + "/en/widgets/tides", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(Math.max(0, 7000 - (Date.now() - t0)));
  await p.screenshot({ path: out + "/" + name + ".png", fullPage: true });
  say({
    shot: name,
    how,
    previousWorker: previous,
    savedHidden: !!hide,
    kept,
    asked,
    text: await text(p),
  });
  await c.close();
}
if (which === "278") {
  await saved("stall-before", phone, {
    previous: true,
    how: "stall",
    hide: true,
  });
  await saved("stall-after", phone, { previous: true, how: "stall" });
  await saved("stall-new-worker", phone, { previous: false, how: "stall" });
  await saved("stall-desktop", desktop, { previous: true, how: "stall" });
}
await saved("offline-phone", phone, { previous: false, how: "offline" });
await saved("offline-desktop", desktop, { previous: false, how: "offline" });
await browser.close();
const b1 = await build();
say({ servedAtEnd: b1.data.commit, at: b1.meta.generated_at });
writeFileSync(out + "/log.txt", log.join("\n") + "\n");
process.exit(0);
