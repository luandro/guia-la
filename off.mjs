import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(
  "/home/luandro/Dev/eu/guia.la/.worktrees/tides-now-227/package.json",
)("@playwright/test");
const S = "https://guia-la-test.mangadl.workers.dev";
http
  .createServer((q, r) => {
    const u = https.request(
      S + q.url,
      { method: q.method, headers: { ...q.headers, host: new URL(S).host } },
      (x) => {
        r.writeHead(x.statusCode, x.headers);
        x.pipe(r);
      },
    );
    u.on("error", () => r.destroy());
    q.pipe(u);
  })
  .listen(8798, "127.0.0.1");
const P = "http://127.0.0.1:8798";
const b = await chromium.launch({ channel: "chrome" });
for (let i = 0; i < 12; i++) {
  const settle = i % 2 === 1;
  const c = await b.newContext({
    ...devices["Pixel 7"],
    timezoneId: "America/Belem",
  });
  const p = await c.newPage();
  await p.goto(P + "/en/widgets/tides", { waitUntil: "networkidle" });
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForTimeout(settle ? 8000 : 800);
  const st = await p.evaluate(async () => {
    const o = {};
    for (const n of await caches.keys()) {
      const k = (await (await caches.open(n)).keys()).map(
        (x) => new URL(x.url).pathname,
      );
      o[n] = [k.length, k.filter((x) => x.includes("widgets/tides"))];
    }
    return o;
  });
  await c.setOffline(true);
  await p
    .goto(P + "/en/widgets/tides", { waitUntil: "domcontentloaded" })
    .catch((e) => console.log(e.message));
  await p.waitForTimeout(3000);
  console.log(
    i,
    settle ? "8s" : "0.8s",
    JSON.stringify(st),
    "=>",
    (await p.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 90),
  );
  await c.close();
}
await b.close();
process.exit(0);
