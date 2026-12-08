// Serves the REAL Worker entry (apps/api/src/index.ts) over HTTP inside
// workerd through Miniflare, offline: no account and no network. A local D1
// gets the repo migrations and a Cotijuba seed; Access bindings are dummy
// values with the real shapes. Every assertion goes through the Worker's own
// fetch, so the Hono app, its middleware order, the repository and D1 all run
// as they do in production. Plain node:test, like parity.run.ts.
//
// The bundle is built with esbuild (exact pin 0.28.2, already in the lockfile
// through Vite): workerd cannot load TypeScript or extensionless workspace
// imports on its own.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { build } from "esbuild";
import { Miniflare } from "miniflare";
import type { MiniflareOptions } from "miniflare";

import { ROUTE_TABLE } from "../../apps/api/src/route-table.ts";
import { CACHE_CONTROL } from "../../apps/api/src/middleware/cache.ts";
import {
  errorEnvelopeSchema,
  metaSchema,
} from "../../packages/contracts/src/envelope.ts";
import { applyMigrations } from "../../packages/db/src/migrate.ts";
import {
  seedDestination,
  seedEditorRole,
  seedRows,
} from "../../packages/db/src/test-support.ts";
import type { D1Like } from "../../packages/db/src/d1.ts";

/** A fake team with the real Access domain shape. Never contacted. */
const ISSUER = "https://guia-la-smoke.cloudflareaccess.com";
/** A fake audience tag: 64 characters of [A-Za-z0-9], the real tag's shape. */
const AUDIENCE = "smokeaudience" + "0".repeat(51);
const CERTS_URL = ISSUER + "/cdn-cgi/access/certs";
const TOKEN_HEADER = "cf-access-jwt-assertion";
const DESTINATION = "cotijuba";
const PLACE_ID = "pa-praia";
const UNKNOWN = "nowhere";

const root = join(import.meta.dirname, "../..");

/** The real Worker entry, bundled as one ES module for workerd. */
async function bundle(): Promise<string> {
  const result = await build({
    entryPoints: [join(root, "apps/api/src/index.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    // Workspace packages declare main, not exports: neutral ignores main
    // unless it is named.
    mainFields: ["module", "main"],
    conditions: ["workerd", "worker"],
    target: "es2022",
    logLevel: "silent",
  });
  const [file] = result.outputFiles ?? [];
  assert.ok(file, "esbuild produced no bundle");
  return file.text;
}

const state = await mkdtemp(join(tmpdir(), "workerd-http-"));
after(async () => {
  await rm(state, { recursive: true, force: true });
});

// Outbound fetch from the isolate: recorded and refused. The smoke must never
// reach the network, and a keyset fetch must fail closed instead of hanging.
const outbound: string[] = [];
const options: MiniflareOptions = {
  modules: true,
  script: await bundle(),
  compatibilityDate: "2026-07-01",
  // Never fetch Cloudflare's cf.json to fill request.cf (parity.run.ts does
  // the same); this run must work with the network denied.
  cf: false,
  d1Databases: { DB: "workerd-http" },
  d1Persist: join(state, "d1"),
  bindings: { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: AUDIENCE },
  outboundService: (request: { url: string }) => {
    outbound.push(request.url);
    // Miniflare types this handler with its bundled undici Response; at run
    // time it is an ordinary Response, and a refusal is all this needs.
    return new Response("offline", { status: 503 }) as never;
  },
};
const mf = new Miniflare(options);
after(async () => {
  await mf.dispose();
});

type WorkerResponse = Awaited<ReturnType<Miniflare["dispatchFetch"]>>;
type WorkerInit = NonNullable<Parameters<Miniflare["dispatchFetch"]>[1]>;

const d1 = await mf.getD1Database("DB");
const db = d1 as unknown as D1Like;
await applyMigrations(db as unknown as Parameters<typeof applyMigrations>[0]);

// The Cotijuba seed, the destination-A rows of apps/api/test/seed.test-helper
// (one destination, its places, boats, tides and one editor), written through
// the same destination-scoped test-support helpers.
const at = Date.now();
const hour = 3_600_000;
const entry = (text: string) => ({
  name: text,
  summary: text + " summary",
  machineTranslated: false,
});
const label = (text: string) => ({ en: { text, machineTranslated: false } });
const checkedAt = new Date(at - hour);
const provenance = {
  source: "smoke-seed",
  sourceUrl: "https://example.invalid/smoke",
  checkedAt,
  license: "CC-BY-4.0",
  status: "published" as const,
};
const cotijuba = await seedDestination(db, {
  id: "d-cot",
  slug: DESTINATION,
  name: "Cotijuba",
  defaultLocale: "en",
  locales: ["en", "pt-BR"],
  timeZone: "America/Belem",
  flags: { boats: true },
});
await seedRows(db, cotijuba, "categories", [
  { id: "beach", label: label("Smoke beach") },
  { id: "restaurant", label: label("Smoke restaurant") },
]);
await seedRows(db, cotijuba, "places", [
  {
    id: PLACE_ID,
    slug: "praia",
    categoryId: "beach",
    lat: -1.2,
    lng: -48.6,
    content: {
      en: entry("Smoke praia en"),
      "pt-BR": entry("Smoke praia pt"),
    },
    ...provenance,
  },
  {
    id: "pa-rascunho",
    slug: "rascunho",
    categoryId: "beach",
    lat: 0,
    lng: 0,
    content: { en: entry("Smoke DRAFT") },
    ...provenance,
    status: "draft",
  },
]);
await seedRows(db, cotijuba, "boatSchedules", [
  {
    id: "ba-smoke-1",
    routeFrom: "Smoke pier",
    routeTo: "Smoke island",
    operator: "Smoke op",
    daysOfWeek: 127, // every day, so a departure is always ahead
    departures: ["07:30", "21:30"],
    exceptions: [],
    validFrom: "2026-01-05",
    validUntil: "2030-12-31",
    ...provenance,
  },
]);
await seedRows(db, cotijuba, "tideObservations", [
  {
    id: "t-smoke-1",
    stationId: "SMOKE-station",
    source: "SMOKE-src",
    fetchedAt: new Date(at - hour),
    validFrom: new Date(at - 12 * hour),
    validUntil: new Date(at + 12 * hour),
    points: [-6, 0, 6].map((h) => ({
      at: at + h * hour,
      height_m: 1 + h / 10,
    })),
  },
]);
await seedRows(db, cotijuba, "tideFetchStatus", [
  {
    source: "SMOKE-src",
    lastAttemptAt: new Date(at - hour),
    lastSuccessAt: new Date(at - hour),
    status: "ok",
    failureReason: null,
  },
]);
await seedEditorRole(db, cotijuba, {
  id: "role-smoke-editor",
  email: "editor@example.org",
  role: "editor",
});

const get = (path: string, init: WorkerInit = {}) =>
  mf.dispatchFetch("http://smoke.invalid" + path, init);

/** The route pattern with every parameter bound to a seeded value. */
const concrete = (path: string) =>
  path
    .replace(":slug", DESTINATION)
    .replace(":placeSlug", "praia")
    .replace(":placeId", PLACE_ID);

const bodyOf = async (
  res: WorkerResponse,
): Promise<Record<string, unknown>> => {
  const body: unknown = await res.json();
  assert.ok(
    typeof body === "object" && body !== null && !Array.isArray(body),
    "the answer is a JSON object",
  );
  return body as Record<string, unknown>;
};

/** A success envelope: the shared meta contract and a data member. */
async function expectOk(res: WorkerResponse, path: string) {
  assert.equal(res.status, 200, path + " answers 200");
  const body = await bodyOf(res);
  assert.ok("data" in body, path + " carries data");
  metaSchema.parse(body.meta);
  assert.equal(res.headers.get("set-cookie"), null, path + " sets no cookie");
  return { res, body };
}

/** An error envelope with this code, never cacheable. */
async function expectError(res: WorkerResponse, status: number, code: string) {
  assert.equal(res.status, status);
  const body = errorEnvelopeSchema.parse(await bodyOf(res));
  assert.equal(body.error.code, code);
  assert.equal(res.headers.get("cache-control"), "no-store");
}

const placeCount = async (): Promise<number> => {
  const row = await d1
    .prepare("SELECT COUNT(*) AS n FROM places")
    .first<{ n: number }>();
  assert.ok(row);
  return row.n;
};

describe("the real Worker entry over HTTP in workerd", () => {
  it("serves every public GET route of the route table with its cache class", async () => {
    const rows = ROUTE_TABLE.filter(
      (r) => r.method === "GET" && r.auth === "public",
    );
    assert.ok(rows.length > 0, "the route table has public GET routes");
    for (const row of rows) {
      const path = concrete(row.path);
      assert.doesNotMatch(path, /:/, "every parameter is bound");
      const { res, body } = await expectOk(await get(path), path);
      assert.equal(
        (body.meta as { cache?: string }).cache,
        row.cacheClass,
        path + " reports its class",
      );
      const header = res.headers.get("cache-control");
      assert.ok(header, path + " sends Cache-Control");
      if (row.path.includes("boats") || row.path.includes("tides")) {
        // These cap max-age at what is left of the answer's validity.
        const match = /^public, max-age=(\d+)$/.exec(header);
        assert.ok(match, path + " is public: " + header);
        const seconds = Number(match[1]);
        assert.ok(seconds > 0 && seconds <= 60, path + " max-age " + header);
      } else {
        assert.equal(header, CACHE_CONTROL[row.cacheClass], path);
      }
    }
  });

  it("answers an unknown destination with the 404 envelope", async () => {
    await expectError(
      await get("/v1/destinations/" + UNKNOWN),
      404,
      "not_found",
    );
  });

  it("answers every admin route 401 without the Access token, and with garbage", async () => {
    const rows = ROUTE_TABLE.filter((r) => r.auth !== "public");
    assert.ok(rows.length > 0, "the route table has protected routes");
    for (const row of rows) {
      const path = concrete(row.path);
      const init: WorkerInit = { method: row.method };
      await expectError(await get(path, init), 401, "unauthorized");
      await expectError(
        await get(path, {
          ...init,
          headers: { [TOKEN_HEADER]: "not.a.token" },
        }),
        401,
        "unauthorized",
      );
    }
    // An unknown /v1/admin path is a 401 too, never a 404 that maps the admin.
    await expectError(await get("/v1/admin/nowhere"), 401, "unauthorized");
  });

  it("refuses writes without a token and writes nothing", async () => {
    const before = await placeCount();
    const write = { headers: { "content-type": "application/json" } };
    await expectError(
      await get("/v1/admin/destinations/" + DESTINATION + "/places", {
        ...write,
        method: "POST",
        body: "{}",
      }),
      401,
      "unauthorized",
    );
    await expectError(
      await get(
        "/v1/admin/destinations/" + DESTINATION + "/places/" + PLACE_ID,
        { ...write, method: "PATCH", body: "{}" },
      ),
      401,
      "unauthorized",
    );
    assert.equal(await placeCount(), before, "no place row was written");
  });

  it(
    "fails closed with 401 when a token needs the certs endpoint (no network)",
    { timeout: 10_000 },
    async () => {
      const segment = (value: unknown) =>
        Buffer.from(JSON.stringify(value)).toString("base64url");
      const token = [
        segment({ alg: "RS256", typ: "JWT", kid: "smoke-key" }),
        segment({
          iss: ISSUER,
          aud: AUDIENCE,
          sub: "smoke",
          email: "smoke@example.org",
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
        "c2ln", // a well-formed base64url signature, never verified
      ].join(".");
      const before = outbound.length;
      await expectError(
        await get("/v1/admin/destinations/" + DESTINATION + "/whoami", {
          headers: { [TOKEN_HEADER]: token },
        }),
        401,
        "unauthorized",
      );
      assert.ok(
        outbound.length > before,
        "the keyset fetch was attempted and intercepted",
      );
      for (const url of outbound) {
        assert.equal(url, CERTS_URL, "nothing but the certs URL leaves");
      }
    },
  );
});
