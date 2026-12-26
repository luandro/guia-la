// The site as a visitor meets it, right after it went online: the pages, the
// API's answers, and that both are the version that was just sent.
import { setTimeout as sleep } from "node:timers/promises";

import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { destinations, UI_LOCALES } from "../../packages/core/src/index.ts";

/** A new version reaches every Cloudflare location within about a minute. */
const APPEAR_MS = 90_000;
/**
 * The free plan stops a Worker that keeps taking too long, so a route that
 * answers once may still fail under use. Ask each one this many times.
 */
const TIMES = 10;

export async function checkSite(
  origin: string,
  expected: { commit: string; content: CheckedContent },
  appearMs = APPEAR_MS,
): Promise<void> {
  const { commit, content } = expected;
  const get = (path: string) =>
    fetch(origin + path, { headers: { "cache-control": "no-cache" } });

  const deadline = Date.now() + appearMs;
  let online = "no answer";
  while (online !== commit) {
    online = await get("/v1/meta/build").then(
      async (res) =>
        res.ok
          ? ((await res.json()) as { data: { commit: string } }).data.commit
          : `status ${res.status}`,
      (error: unknown) => String(error),
    );
    if (online === commit) break;
    if (Date.now() > deadline) {
      throw new Error(
        `${origin} doesn't show version ${commit} yet (it shows: ${online})`,
      );
    }
    await sleep(Math.min(2000, appearMs / 5));
  }

  const problems: string[] = [];
  const locale = destinations[content.destination].defaultLocale;
  const photos = content.places.flatMap((place) => place.photos ?? []);
  const scripts = new Set<string>();
  for (const path of [
    "/",
    // Phones with the old cotiju.app depend on it (tools/offline/sw.js).
    "/sw.js",
    ...UI_LOCALES.map((l) => `/${l}/privacy`),
    `/${locale}/places`,
    ...content.places.map(({ slug }) => `/${locale}/places/${slug}`),
    ...photos.map((photo) => `/photos/${photo.file}`),
  ]) {
    const res = await get(path);
    if (!res.ok) problems.push(`${path} answered ${res.status}`);
    for (const [, src] of (await res.text()).matchAll(
      / src="(\/_expo\/[^"]+)"/g,
    )) {
      if (src) scripts.add(src);
    }
  }
  // A page whose code is missing still answers 200, then breaks in the browser.
  for (const src of scripts) {
    const res = await get(src);
    if (!res.ok) problems.push(`${src} answered ${res.status}`);
  }

  const api = `/v1/destinations/${content.destination}`;
  const routes: [path: string, slugs: string[] | null][] = [
    [`${api}/places?limit=100`, content.places.map((p) => p.slug)],
    [`${api}/services?limit=100`, content.services.map((s) => s.slug)],
    [`${api}/boats/next`, null],
    [`${api}/boats/schedules`, null],
    [`${api}/tides`, null],
  ];
  for (const [path, slugs] of routes) {
    const answers = [];
    for (let i = 0; i < TIMES; i++) answers.push(await get(path));
    const failed = answers.filter((res) => !res.ok);
    if (failed.length > 0) {
      problems.push(
        `${path} failed ${failed.length} of ${TIMES} times (status ${failed[0]?.status})`,
      );
      continue;
    }
    if (slugs === null) continue;
    const body = (await answers[0]?.json()) as { data: { slug: string }[] };
    const served = new Set(body.data.map((row) => row.slug));
    for (const slug of slugs) {
      if (!served.has(slug)) problems.push(`${path} doesn't show ${slug}`);
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `${origin} is online, but:\n` + problems.map((p) => `  ${p}`).join("\n"),
    );
  }
}
