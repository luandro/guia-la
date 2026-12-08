// 07-12: GET /v1/admin/destinations/:slug/cost over HTTP. The numbers come
// from the isolate ledger the app's middleware fills; rows_read is a lower
// bound on the stand-in, so only queries and requests are exact.
import { OPERATIONS } from "@guia-la/contracts";
import type { AdminCostData } from "@guia-la/contracts";
import { createRepositoryContext } from "@guia-la/db";
import { describe, expect, it } from "vitest";

import worker from "../../src/index";
import { createApp } from "../../src/app";
import { TIDE_INGEST_CRON } from "../../src/ingest/cron";
import { CACHE_CONTROL } from "../../src/middleware/cache";
import { placeBody } from "../admin/places.test-helper";
import { TOKEN, tokenFor } from "../auth/route.test-helper";
import { EDITORS, FIXED_NOW, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";

const COST = "/v1/admin/destinations";
const costPath = (slug: string, query = "") => `${COST}/${slug}/cost${query}`;

interface CostBody {
  data: AdminCostData;
  meta: { cache: string; destination: string | null; source: string };
}

/** One cost request; a token is minted for `email` unless one is given. */
async function read(
  w: World,
  slug: string,
  email?: string,
  query = "",
  token?: string,
): Promise<Response> {
  return w.get(costPath(slug, query), {
    headers:
      email === undefined ? {} : { [TOKEN]: token ?? (await w.token(email)) },
  });
}

const bodyOf = async (res: Response): Promise<CostBody> =>
  (await res.json()) as CostBody;

describe("GET /v1/admin/destinations/:slug/cost", () => {
  it("counts each route's requests, queries and rows", async () => {
    const w = await world();
    for (let n = 0; n < 2; n++) {
      expect((await w.get("/v1/destinations/cotijuba/places")).status).toBe(
        200,
      );
    }
    expect((await w.get("/v1/destinations/cotijuba/boats/next")).status).toBe(
      200,
    );
    const res = await read(w, "cotijuba", EDITORS.adminA);
    expect(res.status).toBe(200);
    const body = await bodyOf(res);
    const byRoute = Object.fromEntries(body.data.rows.map((r) => [r.route, r]));
    // destination.get + one scoped read per request.
    const places = byRoute["GET /v1/destinations/:slug/places"]!;
    expect(places).toMatchObject({ requests: 2, queries: 4, rows_written: 0 });
    expect(places.rows_read).toBeGreaterThanOrEqual(1);
    const boats = byRoute["GET /v1/destinations/:slug/boats/next"]!;
    expect(boats).toMatchObject({ requests: 1, queries: 2, rows_written: 0 });
    expect(body.data.totals).toMatchObject({ requests: 3, queries: 6 });
    expect(body.data.scope).toBe("isolate");
    expect(body.data.collecting_since).not.toBeNull();
    expect(body.data.from).toBe("2026-11-30");
    expect(body.data.to).toBe("2026-12-06");
    // The envelope is the contract's, and the cache class is the route's.
    expect(res.headers.get("cache-control")).toBe(
      CACHE_CONTROL["private-no-store"],
    );
    expect(body.meta.cache).toBe("private-no-store");
    expect(body.meta.source).toBe("isolate");
    expect(body.meta.destination).toBe("cotijuba");
    expect(OPERATIONS.getAdminCost.response.safeParse(body).success).toBe(true);
  });

  it("counts a write's written rows", async () => {
    const w = await world();
    const res = await w.get("/v1/admin/destinations/cotijuba/places", {
      method: "POST",
      body: JSON.stringify(placeBody()),
      headers: {
        [TOKEN]: await w.token(EDITORS.a),
        "content-type": "application/json",
      },
    });
    expect(res.status).toBe(201);
    const body = await bodyOf(await read(w, "cotijuba", EDITORS.adminA));
    const row = body.data.rows.find(
      (r) => r.route === "POST /v1/admin/destinations/:slug/places",
    );
    expect(row).toBeDefined();
    // The place and its audit row at least.
    expect(row!.rows_written).toBeGreaterThanOrEqual(2);
    expect(row!.requests).toBe(1);
  });

  it("splits rows by UTC day across midnight", async () => {
    let clock = new Date("2026-12-06T23:59:00.000Z");
    const w = await world({ now: () => clock });
    await w.get("/v1/destinations/cotijuba/places");
    clock = new Date("2026-12-07T00:00:01.000Z");
    await w.get("/v1/destinations/cotijuba/places");
    // Valid at both instants: the world's default token is only valid ±1h.
    const token = await tokenFor(EDITORS.adminA, {
      iat: Date.parse("2026-12-05T00:00:00.000Z") / 1000,
      nbf: Date.parse("2026-12-05T00:00:00.000Z") / 1000,
      exp: Date.parse("2026-12-08T00:00:00.000Z") / 1000,
    });
    const body = await bodyOf(
      await read(w, "cotijuba", EDITORS.adminA, "", token),
    );
    expect(body.data.rows.map((r) => [r.day, r.requests, r.route])).toEqual([
      ["2026-12-06", 1, "GET /v1/destinations/:slug/places"],
      ["2026-12-07", 1, "GET /v1/destinations/:slug/places"],
    ]);
  });

  it("answers the statuses it declares", async () => {
    const w = await world();
    // 401: no token.
    expect((await w.get(costPath("cotijuba"))).status).toBe(401);
    // 403: an editor, a stranger, and an admin of another destination.
    expect((await read(w, "cotijuba", EDITORS.a)).status).toBe(403);
    expect((await read(w, "cotijuba", EDITORS.stranger)).status).toBe(403);
    expect((await read(w, "serra", EDITORS.adminA)).status).toBe(403);
    // 400: an unknown query key, an impossible day, a long span, a reversed one.
    for (const query of [
      "?destination=serra",
      "?from=2026-02-30",
      "?from=2026-11-01&to=2026-12-31",
      "?from=2026-12-07&to=2026-12-06",
    ]) {
      expect(
        (await read(w, "cotijuba", EDITORS.adminA, query)).status,
        query,
      ).toBe(400);
    }
    // 200: the default range, one explicit day, and the 31-day maximum.
    for (const query of [
      "",
      "?from=2026-12-06&to=2026-12-06",
      "?from=2026-12-01&to=2026-12-31",
    ]) {
      const res = await read(w, "cotijuba", EDITORS.adminA, query);
      expect(res.status, query).toBe(200);
    }
  });

  it("records nothing for a 401 or an unmatched 404", async () => {
    const w = await world();
    expect((await w.get(`${COST}/cotijuba/whoami`)).status).toBe(401);
    expect((await w.get("/v1/nowhere")).status).toBe(404);
    const body = await bodyOf(await read(w, "cotijuba", EDITORS.adminA));
    expect(body.data.rows).toEqual([]);
    expect(body.data.collecting_since).toBeNull();
  });

  it("keys routes by pattern, never by a slug or an id", async () => {
    const w = await world();
    await w.get("/v1/destinations/cotijuba/places/praia");
    await w.get(`${COST}/cotijuba/whoami`, {
      headers: { [TOKEN]: await w.token(EDITORS.a) },
    });
    const body = await bodyOf(await read(w, "cotijuba", EDITORS.adminA));
    expect(body.data.rows.length).toBeGreaterThan(0);
    for (const row of body.data.rows) {
      expect(row.route).not.toMatch(/cotijuba|d-a|pa-praia/);
      expect(row.route).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/);
      expect(row.route).toMatch(/^[A-Z]+ \/v1\//);
    }
  });

  it("a scheduled run records the cron for cotijuba only", async () => {
    const w = await world();
    w.stand.resetInvocation();
    const scheduledTime = Date.parse("2026-12-31T03:00:00Z");
    const ctx = createRepositoryContext({ DB: w.stand });
    const range = { from: "2026-12-31", to: "2026-12-31" };
    const rowsOf = async (slug: string) =>
      ctx
        .forDestination((await ctx.resolveDestination(slug))!)
        .cost.days(range);
    const before = await rowsOf("cotijuba");
    await worker.scheduled(
      { cron: TIDE_INGEST_CRON, scheduledTime },
      { DB: w.stand },
    );
    const after = await rowsOf("cotijuba");
    const added = after.filter(
      (r) => !before.some((b) => b.day === r.day && b.route === r.route),
    );
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      day: "2026-12-31",
      route: "SCHEDULED " + TIDE_INGEST_CRON,
      requests: 1,
    });
    expect(added[0]!.queries).toBeGreaterThanOrEqual(1);
    expect(added[0]!.rowsWritten).toBeGreaterThanOrEqual(1);
    // No other destination was charged for the run.
    expect(await rowsOf("serra")).toEqual([]);
  });

  it("a failing meter flush never changes the response", async () => {
    const w = await world();
    const app = createApp({
      auth: w.auth,
      now: () => FIXED_NOW,
      repo: {
        ...createRepositoryContext({ DB: w.stand }),
        flushMeter: () => {
          throw new Error("injected: meter down");
        },
      },
    });
    const res = await app.request("/v1/destinations/cotijuba/places");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(body.data.length).toBeGreaterThan(0);
  });
});
