// The scheduled ingest job (07-9) against the stand-in D1 and the real
// repository: writes are labeled, a failure never copies or invents a series,
// retries are bounded by the injected clock, and a late older result loses.
import type { RepositoryContext } from "@guia-la/db";
import { seedDestination, seedRows } from "@guia-la/db/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import type { Clock } from "../src/clock";
import { FixtureTideProvider } from "../src/ingest/fixture-provider";
import {
  BACKOFF_MS,
  MAX_ATTEMPTS,
  RUN_BUDGET_MS,
  ingestStation,
  runIngest,
  tideWindowOf,
} from "../src/ingest/job";
import type { IngestDeps, IngestTarget } from "../src/ingest/job";
import type {
  ProviderResult,
  TideProvider,
  TideWindow,
} from "../src/ingest/provider";
import { testBindings } from "./helpers.test-helper";

const STATION = "Cotijuba synthetic station";
const ZONE = "America/Belem";
const AT = Date.parse("2026-12-31T12:00:00Z");
const T0 = Date.parse("2026-12-31T14:00:00Z");

type FakeClock = Clock & { advance(ms: number): void; at(): number };
function fakeClock(start: number): FakeClock {
  let t = start;
  const clock = (() => new Date(t)) as FakeClock;
  clock.advance = (ms) => {
    t += ms;
  };
  clock.at = () => t;
  return clock;
}

function depsOf(now: FakeClock, over: Partial<IngestDeps> = {}) {
  const sleeps: number[] = [];
  const deps: IngestDeps = {
    now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now.advance(ms);
    },
    timeout: () => new Promise<void>(() => {}),
    log: () => {},
    ...over,
  };
  return { deps, sleeps };
}

class Scripted implements TideProvider {
  readonly source = "prov";
  calls = 0;
  constructor(private readonly script: (() => Promise<ProviderResult>)[]) {}
  fetchSeries(): Promise<ProviderResult> {
    const step = this.script[Math.min(this.calls, this.script.length - 1)];
    this.calls += 1;
    if (step === undefined) return Promise.reject(new Error("no script"));
    return step();
  }
}

const failing = (): Promise<ProviderResult> =>
  Promise.reject(new Error("boom secret"));

const validSeries = (window: TideWindow, heightM = 1.5) => ({
  stationId: STATION,
  validFrom: window.from,
  validUntil: window.to - 1000,
  points: [{ at: window.from + 3_600_000, heightM }],
});

const okSeries =
  (heightM = 1.5) =>
  async (): Promise<ProviderResult> => ({
    ok: true,
    series: validSeries(tideWindowOf(new Date(AT), ZONE), heightM),
  });

/** Counts the failure status writes a run makes, through a real repository. */
function counting(context: RepositoryContext) {
  const state = { failures: 0 };
  const wrapped: RepositoryContext = {
    ...context,
    forDestination: (id) => {
      const r = context.forDestination(id);
      return {
        ...r,
        tideIngest: {
          ...r.tideIngest,
          recordFailure: (input) => {
            state.failures += 1;
            return r.tideIngest.recordFailure(input);
          },
        },
      };
    },
  };
  return { context: wrapped, state };
}

let ctx: RepositoryContext;
let stand: Awaited<ReturnType<typeof testBindings>>["stand"];
let destination: Awaited<ReturnType<typeof seedDestination>>;

beforeEach(async () => {
  const bindings = await testBindings();
  ctx = bindings.repo;
  stand = bindings.stand;
  destination = await seedDestination(stand, {
    id: "d-a",
    slug: "cotijuba",
    name: "Cotijuba",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: ZONE,
  });
  stand.resetInvocation();
});

const scoped = () => ctx.forDestination(destination);
const allRows = () => scoped().tideObservations.window(1, 8.64e15, 100);

async function seedPriorSeries() {
  await seedRows(stand, destination, "tideObservations", [
    {
      id: "t-prior",
      stationId: "st-prior",
      source: "prov",
      fetchedAt: new Date(T0 - 10_000),
      validFrom: new Date(T0 - 86_400_000),
      validUntil: new Date(T0 + 86_400_000),
      points: [{ at: T0 - 3_600_000, height_m: 1 }],
    },
  ]);
  await seedRows(stand, destination, "tideFetchStatus", [
    {
      source: "prov",
      lastAttemptAt: new Date(T0 - 10_000),
      lastSuccessAt: new Date(T0 - 10_000),
      status: "ok",
      failureReason: null,
    },
  ]);
  stand.resetInvocation();
}

describe("runIngest", () => {
  it("fixture run stores labeled rows", async () => {
    const { deps } = depsOf(fakeClock(T0));
    const target: IngestTarget = {
      destinationSlug: "cotijuba",
      stationId: STATION,
      provider: "fixture",
    };
    const out = await runIngest(
      ctx,
      [target],
      { fixture: new FixtureTideProvider() },
      deps,
      new Date(AT),
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "stored", attempts: 1 });
    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe("fixture");
    expect(await scoped().tideFetchStatus.bySource("fixture")).toMatchObject({
      status: "ok",
    });
  });

  it("one target's failure does not stop the next", async () => {
    const { deps } = depsOf(fakeClock(T0));
    const targets: IngestTarget[] = [
      { destinationSlug: "cotijuba", stationId: STATION, provider: "bad" },
      { destinationSlug: "cotijuba", stationId: STATION, provider: "fixture" },
    ];
    const out = await runIngest(
      ctx,
      targets,
      { bad: new Scripted([failing]), fixture: new FixtureTideProvider() },
      deps,
      new Date(AT),
    );
    expect(out.map((o) => o.kind)).toEqual(["failed", "stored"]);
  });

  it("unknown destination slug or provider is skipped", async () => {
    const { deps } = depsOf(fakeClock(T0));
    const targets: IngestTarget[] = [
      { destinationSlug: "nowhere", stationId: STATION, provider: "fixture" },
      { destinationSlug: "cotijuba", stationId: STATION, provider: "nope" },
    ];
    const out = await runIngest(
      ctx,
      targets,
      { fixture: new FixtureTideProvider() },
      deps,
      new Date(AT),
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      kind: "skipped",
      reason: "unknown_destination",
    });
    expect(out[1]).toMatchObject({
      kind: "skipped",
      reason: "unknown_provider",
    });
  });
});

describe("ingestStation", () => {
  it("a throwing provider writes failed status and leaves the prior series", async () => {
    await seedPriorSeries();
    const before = JSON.stringify(await allRows());
    const { deps } = depsOf(fakeClock(T0));
    const out = await ingestStation(
      scoped(),
      ZONE,
      new Scripted([failing]),
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({ kind: "failed", reason: "provider_error" });
    expect(JSON.stringify(await allRows())).toBe(before);
    const status = await scoped().tideFetchStatus.bySource("prov");
    expect(status).toMatchObject({
      status: "failed",
      failureReason: "provider_error",
      lastSuccessAt: new Date(T0 - 10_000),
    });
    expect(JSON.stringify(status)).not.toContain("boom");
  });

  it("no copy or interpolation on failure", async () => {
    await seedPriorSeries();
    const { deps } = depsOf(fakeClock(T0));
    await ingestStation(
      scoped(),
      ZONE,
      new Scripted([failing]),
      STATION,
      new Date(AT),
      deps,
    );
    const rows = await allRows();
    expect(rows).toHaveLength(1);
    for (const row of rows) {
      expect(row.source).not.toBe("fixture");
      expect(row.fetchedAt.getTime()).toBeLessThan(T0);
    }
  });

  it("invalid data is rejected without retry", async () => {
    const window = tideWindowOf(new Date(AT), ZONE);
    const provider = new Scripted([
      async () => ({
        ok: true,
        series: { ...validSeries(window), stationId: "other" },
      }),
    ]);
    const { deps } = depsOf(fakeClock(T0));
    const out = await ingestStation(
      scoped(),
      ZONE,
      provider,
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({
      kind: "failed",
      attempts: 1,
      reason: "invalid_output",
    });
    expect(provider.calls).toBe(1);
    expect(await allRows()).toHaveLength(0);
  });

  it("bounded retries", async () => {
    const now = fakeClock(T0);
    const { deps, sleeps } = depsOf(now);
    const { context, state } = counting(ctx);
    const provider = new Scripted([failing]);
    const out = await ingestStation(
      context.forDestination(destination),
      ZONE,
      provider,
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({ kind: "failed", attempts: MAX_ATTEMPTS });
    expect(provider.calls).toBe(MAX_ATTEMPTS);
    expect(sleeps).toEqual([...BACKOFF_MS]);
    expect(state.failures).toBe(MAX_ATTEMPTS);
    const status = await scoped().tideFetchStatus.bySource("prov");
    expect(status?.lastAttemptAt.getTime()).toBe(now.at());
  });

  it("retry then success", async () => {
    const now = fakeClock(T0);
    const { deps } = depsOf(now);
    const provider = new Scripted([failing, failing, okSeries(2.2)]);
    const out = await ingestStation(
      scoped(),
      ZONE,
      provider,
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({ kind: "stored", attempts: 3 });
    expect(provider.calls).toBe(3);
    const status = await scoped().tideFetchStatus.bySource("prov");
    expect(status).toMatchObject({ status: "ok" });
    expect(status?.lastAttemptAt.getTime()).toBe(T0 + 3000);
    expect(status?.lastSuccessAt?.getTime()).toBe(T0 + 3000);
  });

  it("run budget stops early", async () => {
    const now = fakeClock(T0);
    const { deps } = depsOf(now, {
      sleep: async () => {
        now.advance(RUN_BUDGET_MS);
      },
    });
    const provider = new Scripted([failing]);
    const out = await ingestStation(
      scoped(),
      ZONE,
      provider,
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({ kind: "failed" });
    expect(provider.calls).toBeLessThan(MAX_ATTEMPTS);
  });

  it("timeout counts as a failed attempt", async () => {
    const { deps } = depsOf(fakeClock(T0), {
      timeout: () => Promise.resolve(),
    });
    const provider: TideProvider = {
      source: "prov",
      fetchSeries: () => new Promise<ProviderResult>(() => {}),
    };
    const out = await ingestStation(
      scoped(),
      ZONE,
      provider,
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({
      kind: "failed",
      reason: "timeout",
      attempts: MAX_ATTEMPTS,
    });
    const status = await scoped().tideFetchStatus.bySource("prov");
    expect(status?.failureReason).toBe("timeout");
  });

  it("older late result never overwrites a newer series", async () => {
    const now = fakeClock(T0);
    const { deps } = depsOf(now);
    let release!: (r: ProviderResult) => void;
    const pending = new Promise<ProviderResult>((resolve) => {
      release = resolve;
    });
    const slow: TideProvider = { source: "prov", fetchSeries: () => pending };
    const window = tideWindowOf(new Date(AT), ZONE);
    const first = ingestStation(
      scoped(),
      ZONE,
      slow,
      STATION,
      new Date(AT),
      deps,
    );
    now.advance(10_000);
    const second = await ingestStation(
      scoped(),
      ZONE,
      new Scripted([okSeries(2.5)]),
      STATION,
      new Date(AT),
      deps,
    );
    expect(second).toMatchObject({ kind: "stored" });
    release({ ok: true, series: validSeries(window, 1.1) });
    expect(await first).toMatchObject({ kind: "superseded" });
    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.fetchedAt.getTime()).toBe(T0 + 10_000);
    expect(rows[0]?.points).toEqual([
      { at: window.from + 3_600_000, height_m: 2.5 },
    ]);
  });

  it("rerunning the same window is idempotent", async () => {
    const { deps } = depsOf(fakeClock(T0));
    const first = await ingestStation(
      scoped(),
      ZONE,
      new Scripted([okSeries()]),
      STATION,
      new Date(AT),
      deps,
    );
    expect(first).toMatchObject({ kind: "stored" });
    const [row] = await allRows();
    const second = await ingestStation(
      scoped(),
      ZONE,
      new Scripted([okSeries()]),
      STATION,
      new Date(AT),
      deps,
    );
    expect(second).toMatchObject({ kind: "superseded" });
    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(row?.id);
  });

  it("after a failed run the tides route says provider_failed with no points", async () => {
    const { deps } = depsOf(fakeClock(T0));
    await ingestStation(
      scoped(),
      ZONE,
      new Scripted([failing]),
      STATION,
      new Date(AT),
      deps,
    );
    stand.resetInvocation();
    const app = createApp({ repo: ctx, now: () => new Date(AT) });
    const res = await app.request("/v1/destinations/cotijuba/tides");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(body.data).toMatchObject({
      data_available: false,
      reason: "provider_failed",
    });
    expect(body.data.points).toBeUndefined();
  });
});
