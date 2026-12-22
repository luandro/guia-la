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
import { after, before, describe, it } from "node:test";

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
/** The seeded local service; the editor service routes name it by UUID (08-5c). */
const SERVICE_ID = "5e0d1c2b-3a49-4f8e-9d7c-6b5a4f3e2d11";
/** A well-formed UUID place the denied PATCH targets. */
const WRITE_ID = "1f0e6d4c-2b3a-4c5d-8e9f-0a1b2c3d4e01";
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

// The isolate and its state directory exist only after the setup hook below;
// every helper asserts that it ran.
let state: string | undefined;
let mf: Miniflare | undefined;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>> | undefined;

const worker = () => {
  assert.ok(mf, "Miniflare is running");
  return mf;
};
const database = () => {
  assert.ok(d1, "the D1 database is set up");
  return d1;
};

/**
 * Dispose the isolate, then remove its state directory: the removal runs even
 * when dispose throws, and both run on success and on a failed setup.
 */
async function cleanup(): Promise<void> {
  try {
    if (mf !== undefined) {
      const running = mf;
      mf = undefined;
      await running.dispose();
    }
  } finally {
    if (state !== undefined) {
      const dir = state;
      state = undefined;
      await rm(dir, { recursive: true, force: true });
    }
  }
}

// Outbound fetch from the isolate: recorded and refused. The smoke must never
// reach the network, and a keyset fetch must fail closed instead of hanging.
const outbound: string[] = [];

before(async () => {
  state = await mkdtemp(join(tmpdir(), "workerd-http-"));
  try {
    const options: MiniflareOptions = {
      modules: true,
      script: await bundle(),
      compatibilityDate: "2026-07-01",
      // Never fetch Cloudflare's cf.json to fill request.cf (parity.run.ts
      // does the same); this run must work with the network denied.
      cf: false,
      d1Databases: { DB: "workerd-http" },
      d1Persist: join(state, "d1"),
      bindings: { ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: AUDIENCE },
      outboundService: (request: { url: string }) => {
        outbound.push(request.url);
        // Miniflare types this handler with its bundled undici Response; at
        // run time it is an ordinary Response, and a refusal is all this needs.
        return new Response("offline", { status: 503 }) as never;
      },
    };
    mf = new Miniflare(options);

    d1 = await mf.getD1Database("DB");
    const db = d1 as unknown as D1Like;
    await applyMigrations(
      db as unknown as Parameters<typeof applyMigrations>[0],
    );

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
    const label = (text: string) => ({
      en: { text, machineTranslated: false },
    });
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
      {
        id: WRITE_ID,
        slug: "alvo",
        categoryId: "beach",
        lat: 0,
        lng: 0,
        content: { en: entry("Smoke target") },
        ...provenance,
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
    // 08-5: one published service with a consented, published phone.
    await seedRows(db, cotijuba, "localServices", [
      {
        id: SERVICE_ID,
        slug: "mototaxi",
        placeId: PLACE_ID,
        content: { en: entry("Smoke mototaxi en") },
        contactPhone: "(00) 0000-0100",
        contactEmail: null,
        contactConsent: true,
        publishContact: true,
        ...provenance,
      },
    ]);
    await seedEditorRole(db, cotijuba, {
      id: "role-smoke-editor",
      email: "editor@example.org",
      role: "editor",
    });
  } catch (error) {
    // Dispose first, then remove the temp dir, even when setup failed halfway.
    await cleanup();
    throw error;
  }
});

after(cleanup);

type WorkerResponse = Awaited<ReturnType<Miniflare["dispatchFetch"]>>;
type WorkerInit = NonNullable<Parameters<Miniflare["dispatchFetch"]>[1]>;

const get = (path: string, init: WorkerInit = {}) =>
  worker().dispatchFetch("http://smoke.invalid" + path, init);

/** The route pattern with every parameter bound to a seeded value. */
const concrete = (path: string) =>
  path
    .replace(":slug", DESTINATION)
    .replace(":placeSlug", "praia")
    .replace(":serviceSlug", "mototaxi")
    .replace(":serviceId", SERVICE_ID)
    .replace(":placeId", PLACE_ID)
    // routeIdOf("Smoke pier", "Smoke island"), the seeded smoke route (08-3a).
    .replace(":routeId", "r-3b222205136f4195");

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
  const row = await database()
    .prepare("SELECT COUNT(*) AS n FROM places")
    .first<{ n: number }>();
  assert.ok(row);
  return row.n;
};

/** The id of the row with this destination and slug, or null. */
const rowBySlug = async (slug: string) =>
  database()
    .prepare(
      "SELECT id FROM places WHERE destination_id = 'd-cot' AND slug = ?",
    )
    .bind(slug)
    .first<{ id: string }>();

/** A full target row and every audit row of its destination. */
interface Snapshot {
  place: Record<string, unknown> | null;
  audit: Record<string, unknown>[];
}
async function snapshot(id: string): Promise<Snapshot> {
  const db = database();
  const place = await db
    .prepare("SELECT * FROM places WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  const audit = await db
    .prepare(
      "SELECT * FROM content_audit WHERE destination_id = 'd-cot' ORDER BY id",
    )
    .all<Record<string, unknown>>();
  return { place: place ?? null, audit: audit.results };
}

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

  it("refuses valid writes without a token, and with garbage, and writes nothing", async () => {
    const before = await placeCount();
    // One snapshot before any request: the target row and the destination's
    // audit rows must stay equal to it after every denied request.
    const initial = await snapshot(WRITE_ID);
    const unchanged = async (what: string) =>
      assert.deepEqual(await snapshot(WRITE_ID), initial, what);
    const garbage = { [TOKEN_HEADER]: "not.a.token" };
    // Valid bodies: the default locale is en and the category exists, so a
    // refusal can only come from the missing credential, never the body.
    const create = JSON.stringify({
      slug: "praia-nova",
      category_id: "beach",
      lat: -1.5,
      lng: -48.5,
      source: "smoke",
      source_url: "https://example.invalid/nova",
      checked_at: "2026-11-01T00:00:00.000Z",
      license: "CC-BY-4.0",
      content: {
        en: {
          name: "NEW-PLACE-NAME",
          summary: "NEW-PLACE-NAME summary",
          machineTranslated: false,
        },
      },
    });
    const patch = JSON.stringify({
      version: 1,
      content: {
        en: {
          name: "PATCHED-NAME",
          summary: "PATCHED-NAME summary",
          machineTranslated: false,
        },
      },
    });
    const json = { "content-type": "application/json" };
    const post = (headers: Record<string, string> = json) =>
      get("/v1/admin/destinations/" + DESTINATION + "/places", {
        method: "POST",
        body: create,
        headers,
      });
    await expectError(await post(), 401, "unauthorized");
    await unchanged("a POST without a token wrote no place or audit row");
    await expectError(await post({ ...json, ...garbage }), 401, "unauthorized");
    await unchanged("a POST with garbage wrote no place or audit row");
    assert.equal(
      await rowBySlug("praia-nova"),
      null,
      "the proposed new slug row is absent",
    );

    const patchOf = (headers: Record<string, string> = json) =>
      get("/v1/admin/destinations/" + DESTINATION + "/places/" + WRITE_ID, {
        method: "PATCH",
        body: patch,
        headers,
      });
    await expectError(await patchOf(), 401, "unauthorized");
    await unchanged("a PATCH without a token wrote no place or audit row");
    await expectError(
      await patchOf({ ...json, ...garbage }),
      401,
      "unauthorized",
    );
    await unchanged("a PATCH with garbage wrote no place or audit row");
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
