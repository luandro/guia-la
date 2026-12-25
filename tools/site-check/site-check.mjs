#!/usr/bin/env node
// Is the guide up, the way a visitor gets it? The list of places, one place
// from it and the API each have to answer, with the guide's own content.
// site-check.yml runs this every half hour and GitHub emails the owner when it
// fails; docs/runbooks/launch.md says how to turn that on.
//
// Usage: node tools/site-check/site-check.mjs https://cotiju.app
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LIST = "/pt-BR/places";
const API = "/v1/destinations/cotijuba/places?limit=1";

async function get(origin, path) {
  try {
    const response = await fetch(origin + path, {
      headers: { "cache-control": "no-cache" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    return await response.text();
  } catch (error) {
    throw new Error(`${path}: ${error.cause?.code ?? error.message}`, {
      cause: error,
    });
  }
}

async function pages(origin) {
  const list = await get(origin, LIST);
  const place = list.match(/href="(\/pt-BR\/places\/[a-z0-9-]+)"/)?.[1];
  if (!place) throw new Error(`${LIST}: isn't the guide's list of places`);
  const page = await get(origin, place);
  // The list names the place too. An error screen's title isn't on it.
  const title = page.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1];
  if (!title || !list.includes(title)) {
    throw new Error(`${place}: doesn't show that place`);
  }
}

async function api(origin) {
  const text = await get(origin, API);
  let places;
  try {
    places = JSON.parse(text).data;
  } catch {
    // Not JSON: another program answered.
  }
  if (typeof places?.[0]?.slug !== "string") {
    throw new Error(`${API}: names no place`);
  }
}

/** What is wrong with the site now; empty when all is well. */
export async function siteProblems(origin) {
  const checks = await Promise.allSettled([pages(origin), api(origin)]);
  return checks.flatMap((check) =>
    check.status === "rejected" ? [check.reason.message] : [],
  );
}

/** One slow moment is no outage: only a site that fails every try counts. */
export async function checkSite(origin, { tries = 3, pauseMs = 30_000 } = {}) {
  let problems = await siteProblems(origin);
  for (let left = tries - 1; left > 0 && problems.length > 0; left--) {
    await sleep(pauseMs);
    problems = await siteProblems(origin);
  }
  return problems;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const origin = process.argv[2]?.replace(/\/$/, "");
  if (!origin || !URL.canParse(origin)) {
    console.error("Usage: node tools/site-check/site-check.mjs <https://site>");
    process.exit(2);
  }
  const problems = await checkSite(origin);
  if (problems.length > 0) {
    console.error(`${origin} has a problem:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`${origin} is up`);
}
