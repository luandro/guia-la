// The scheduled ingest job (07-9) against the stand-in D1 and the real
// repository: writes are labeled, a failure never copies or invents a series,
// retries are bounded by the injected clock, and a late older result loses.
import type { RepositoryContext } from "@guia-la/db";
import { seedDestination, seedRows } from "@guia-la/db/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app";
import { startOfLocalDay } from "../src/boats";
import type { Clock } from "../src/clock";
import { TIDE_INGEST_CRON } from "../src/ingest/cron";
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
import {
  CRON_WALL_BUDGET_MS,
  STATION_BOUND_MS,
  STATION_WORST_MS,
} from "../src/plan";
import type {
  ProviderResult,
  TideProvider,
  TideWindow,
} from "../src/ingest/provider";
import { handleScheduled, realTimers } from "../src/scheduled";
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

/**
 * A clock that advances by `step` on every read, so each later sample is more
 * pessimistic; sleeps advance the same timeline.
 */
function tickingClock(start: number, step: number): FakeClock {
  let t = start;
  const clock = (() => {
    const at = t;
    t += step;
    return new Date(at);
  }) as FakeClock;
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

/** A provider that throws before returning a promise, like a non-async adapter. */
class SyncThrower implements TideProvider {
  readonly source = "prov";
  calls = 0;
  fetchSeries(): Promise<ProviderResult> {
    this.calls += 1;
    throw new Error("sync boom");
  }
}

/** A provider that answers with a series spanning whatever window it is given. */
const windowSeries = (heightM = 1.5): TideProvider => ({
  source: "prov",
  async fetchSeries(_stationId, window) {
    return { ok: true, series: validSeries(window, heightM) };
  },
});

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

/**
 * A repository whose failure writes take `ms` of the fake clock. D1 work is
 * not counted by RUN_BUDGET_MS, which is exactly what the dispatch deadline
 * has to cover.
 */
function slowFailureWrites(
  context: RepositoryContext,
  now: FakeClock,
  ms: number,
) {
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
            now.advance(ms);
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

describe("dispatch wall deadline", () => {
  const target = (): IngestTarget => ({
    destinationSlug: "cotijuba",
    stationId: STATION,
    provider: "bad",
  });

  it("admits 10 paid targets that all time out, with D1 writes inside the allowance", async () => {
    // The stand-in enforces D1's Free 50-query limit by default; one paid
    // dispatch may run 1000.
    const bindings = await testBindings({ maxQueriesPerInvocation: 1000 });
    await seedDestination(bindings.stand, {
      id: "d-a",
      slug: "cotijuba",
      name: "Cotijuba",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: ZONE,
    });
    bindings.stand.resetInvocation();
    const now = fakeClock(T0);
    // Every attempt burns its full deadline on the fake clock.
    const { deps } = depsOf(now, {
      plan: "paid",
      timeout: async (ms) => {
        now.advance(ms);
      },
    });
    // 1 s per failure write: 4 writes per station, inside the 10 s allowance.
    const slow = slowFailureWrites(bindings.repo, now, 1_000);
    const out = await runIngest(
      slow.context,
      Array.from({ length: 10 }, target),
      { bad: new Scripted([failing]) },
      deps,
      new Date(AT),
    );
    expect(out).toHaveLength(10);
    expect(out.some((o) => o.kind === "deferred")).toBe(false);
    expect(slow.state.failures).toBe(10 * MAX_ATTEMPTS);
    // 10 x (67 s worst case + 4 s of D1 writes) fits both the 77 s bound
    // and the 840 s wall budget.
    expect(now.at() - T0).toBe(10 * (STATION_WORST_MS + 4_000));
    expect(now.at() - T0).toBeLessThanOrEqual(10 * STATION_BOUND_MS);
  });

  it("defers the tail when D1 writes are slow, before the wall budget", async () => {
    const now = fakeClock(T0);
    const logs: { event: string; [k: string]: unknown }[] = [];
    const { deps } = depsOf(now, { plan: "paid", log: (e) => logs.push(e) });
    // Each station burns its whole run budget in a D1 failure write alone.
    const slow = slowFailureWrites(ctx, now, RUN_BUDGET_MS);
    const provider = new Scripted([failing]);
    const out = await runIngest(
      slow.context,
      Array.from({ length: 10 }, target),
      { bad: provider },
      deps,
      new Date(AT),
    );
    expect(out).toHaveLength(10);
    const firstDeferred = out.findIndex((o) => o.kind === "deferred");
    expect(firstDeferred).toBeGreaterThan(0);
    // From the first deferral on, every target is deferred, never started.
    expect(out.slice(firstDeferred).every((o) => o.kind === "deferred")).toBe(
      true,
    );
    expect(out[firstDeferred]).toMatchObject({
      kind: "deferred",
      reason: "wall_budget",
      target: target(),
    });
    expect(provider.calls).toBe(firstDeferred);
    expect(slow.state.failures).toBe(firstDeferred);
    // The decision the run made: the last started station fitted the
    // bound, the next one did not.
    expect(
      (firstDeferred - 1) * RUN_BUDGET_MS + STATION_BOUND_MS,
    ).toBeLessThanOrEqual(CRON_WALL_BUDGET_MS);
    expect(firstDeferred * RUN_BUDGET_MS + STATION_BOUND_MS).toBeGreaterThan(
      CRON_WALL_BUDGET_MS,
    );
    // One event for the whole run, with a count and no target details.
    expect(logs.filter((e) => e.event === "ingest_deferred")).toEqual([
      {
        event: "ingest_deferred",
        reason: "wall_budget",
        count: 10 - firstDeferred,
      },
    ]);
  });

  it("starts at the UTC day's index and wraps, so consecutive days differ", async () => {
    // Unknown slugs skip after one read each: cheap stand-ins that still
    // come back in processing order.
    const list: IngestTarget[] = Array.from({ length: 5 }, (_, i) => ({
      destinationSlug: "nowhere",
      stationId: "st-" + i,
      provider: "fixture",
    }));
    const order = async (at: number) =>
      (
        await runIngest(ctx, list, {}, depsOf(fakeClock(T0)).deps, new Date(at))
      ).map((o) => o.target.stationId);
    const day = Math.floor(AT / 86_400_000);
    const expected = (d: number) =>
      Array.from({ length: 5 }, (_, i) => "st-" + ((d + i) % 5));
    expect(await order(AT)).toEqual(expected(day));
    expect(await order(AT + 86_400_000)).toEqual(expected(day + 1));
    expect(await order(AT)).not.toEqual(await order(AT + 86_400_000));
  });

  it("fast stations never trip it: the free path is unchanged", async () => {
    const now = fakeClock(T0);
    const { deps } = depsOf(now);
    const out = await runIngest(
      ctx,
      Array.from({ length: 8 }, () => ({
        destinationSlug: "cotijuba",
        stationId: STATION,
        provider: "fixture",
      })),
      { fixture: new FixtureTideProvider() },
      deps,
      new Date(AT),
    );
    expect(out).toHaveLength(8);
    expect(out.some((o) => o.kind === "deferred")).toBe(false);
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

  it("a provider that throws synchronously records provider_error and retries", async () => {
    await seedPriorSeries();
    const provider = new SyncThrower();
    const { deps } = depsOf(fakeClock(T0));
    // The defect escapes ingestStation; map that to an outcome so the red run
    // fails on the assertion, not on the throw.
    const out = await ingestStation(
      scoped(),
      ZONE,
      provider,
      STATION,
      new Date(AT),
      deps,
    ).catch(() => ({ kind: "escaped" as const }));
    expect(out).toMatchObject({
      kind: "failed",
      reason: "provider_error",
      attempts: MAX_ATTEMPTS,
    });
    expect(provider.calls).toBe(MAX_ATTEMPTS);
    expect(await scoped().tideFetchStatus.bySource("prov")).toMatchObject({
      status: "failed",
      failureReason: "provider_error",
    });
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
    // The sleep overshoots the whole budget: no further attempt may start.
    expect(provider.calls).toBe(1);
  });

  it("the dispatch deadline comes from the same sample as the budget", async () => {
    // Every read costs 25 s. The post-sleep check still sees budget, but the
    // next sample is past the run budget: the old double read used the earlier
    // sample for the budget and armed the attempt with a negative deadline.
    const timeouts: number[] = [];
    const { deps } = depsOf(tickingClock(T0, 25_000), {
      timeout: (ms) => {
        timeouts.push(ms);
        return new Promise<void>(() => {});
      },
    });
    await ingestStation(
      scoped(),
      ZONE,
      new Scripted([failing]),
      STATION,
      new Date(AT),
      deps,
    );
    expect(timeouts.length).toBeGreaterThan(0);
    expect(timeouts.every((ms) => ms > 0)).toBe(true);
  });

  it("a dispatch sample past the run budget is refused", async () => {
    // Two adjacent reads can straddle the whole budget: the sample right
    // before the dispatch decides, and no attempt may start without budget.
    const { deps } = depsOf(tickingClock(T0, RUN_BUDGET_MS));
    const provider = new Scripted([failing]);
    const out = await ingestStation(
      scoped(),
      ZONE,
      provider,
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({ kind: "failed", attempts: 0 });
    expect(provider.calls).toBe(0);
  });

  it("a spent budget refuses the next dispatch with the last reason", async () => {
    // The post-sleep check passes at 91 s, the next sample is 121 s: the
    // dispatch is refused and the outcome reports the last attempt.
    const { deps } = depsOf(tickingClock(T0, 30_000));
    const provider = new Scripted([failing]);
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
      reason: "provider_error",
    });
    expect(provider.calls).toBe(1);
  });

  it("an attempt's deadline never exceeds the remaining run budget", async () => {
    const now = fakeClock(T0);
    const timeouts: number[] = [];
    const { deps } = depsOf(now, {
      sleep: async () => {
        now.advance(RUN_BUDGET_MS - 1_000);
      },
      timeout: (ms) => {
        timeouts.push(ms);
        return Promise.resolve();
      },
    });
    const out = await ingestStation(
      scoped(),
      ZONE,
      new Scripted([failing]),
      STATION,
      new Date(AT),
      deps,
    );
    expect(out).toMatchObject({ kind: "failed" });
    // First attempt gets the full deadline; after the sleep only 1 s is left.
    expect(timeouts).toEqual([15_000, 1_000]);
  });

  it("a point inside the series but outside the request is invalid_output", async () => {
    const window = tideWindowOf(new Date(AT), ZONE);
    const provider = new Scripted([
      async () => ({
        ok: true,
        series: {
          stationId: STATION,
          validFrom: window.from - 1000,
          validUntil: window.to - 1000,
          points: [{ at: window.from - 500, heightM: 1 }],
        },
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

  it("a timed-out attempt aborts the provider request", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const provider: TideProvider = {
      source: "prov",
      fetchSeries: (
        _stationId: string,
        _window: TideWindow,
        signal?: AbortSignal,
      ) => {
        signals.push(signal);
        return new Promise<ProviderResult>(() => {});
      },
    };
    const { deps } = depsOf(fakeClock(T0), {
      timeout: () => Promise.resolve(),
    });
    await ingestStation(scoped(), ZONE, provider, STATION, new Date(AT), deps);
    expect(signals).toHaveLength(MAX_ATTEMPTS);
    for (const signal of signals) {
      expect(signal).toBeDefined();
      expect(signal?.aborted).toBe(true);
    }
  });

  it("realTimers.timeout clears its timer when the attempt settles", async () => {
    vi.useFakeTimers();
    try {
      const { deps } = depsOf(fakeClock(T0), { timeout: realTimers.timeout });
      const out = await ingestStation(
        scoped(),
        ZONE,
        new Scripted([okSeries()]),
        STATION,
        new Date(AT),
        deps,
      );
      expect(out).toMatchObject({ kind: "stored" });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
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

describe("plan-sized ingest", () => {
  // Unknown slugs skip after one read each: cheap stand-ins for real targets.
  const targets = (n: number): IngestTarget[] =>
    Array.from({ length: n }, (_, i) => ({
      destinationSlug: "nowhere",
      stationId: "st-" + i,
      provider: "fixture",
    }));

  it("the free plan stops at 8 targets", async () => {
    const { deps } = depsOf(fakeClock(T0));
    const eight = await runIngest(ctx, targets(8), {}, deps, new Date(AT));
    expect(eight).toHaveLength(8);
    await expect(
      runIngest(ctx, targets(9), {}, deps, new Date(AT)),
    ).rejects.toThrow(RangeError);
  });

  it("the paid plan admits 9 to 10 targets and refuses 11", async () => {
    const { deps } = depsOf(fakeClock(T0), { plan: "paid" });
    for (const n of [9, 10]) {
      expect(
        await runIngest(ctx, targets(n), {}, deps, new Date(AT)),
      ).toHaveLength(n);
    }
    await expect(
      runIngest(ctx, targets(11), {}, deps, new Date(AT)),
    ).rejects.toThrow(RangeError);
  });

  it("an unknown plan value reads free", async () => {
    const { deps } = depsOf(fakeClock(T0), { plan: "pro" as never });
    await expect(
      runIngest(ctx, targets(9), {}, deps, new Date(AT)),
    ).rejects.toThrow(RangeError);
  });

  it("caps real seeded targets under a controlled clock", async () => {
    const { deps } = depsOf(fakeClock(T0), { plan: "paid" });
    const real = Array.from({ length: 10 }, () => ({
      destinationSlug: "cotijuba",
      stationId: STATION,
      provider: "fixture",
    }));
    const out = await runIngest(
      ctx,
      real,
      { fixture: new FixtureTideProvider() },
      deps,
      new Date(AT),
    );
    expect(out).toHaveLength(10);
    expect(
      out.every((o) => o.kind === "stored" || o.kind === "superseded"),
    ).toBe(true);
    // The 11th is refused before any provider call or write.
    stand.resetInvocation();
    await expect(
      runIngest(
        ctx,
        [...real, real[0]!],
        { fixture: new FixtureTideProvider() },
        deps,
        new Date(AT),
      ),
    ).rejects.toThrow(RangeError);
  });
});

describe("handleScheduled", () => {
  const event = { cron: TIDE_INGEST_CRON, scheduledTime: AT };
  const targets = (n: number): IngestTarget[] =>
    Array.from({ length: n }, (_, i) => ({
      destinationSlug: "nowhere",
      stationId: "st-" + i,
      provider: "fixture",
    }));

  it("hands the plan to runIngest: paid admits 9 and 10, free refuses 9", async () => {
    const paid = depsOf(fakeClock(T0), { plan: "paid" }).deps;
    for (const n of [9, 10]) {
      const out = await handleScheduled(event, ctx, {
        deps: paid,
        targets: targets(n),
        providers: {},
      });
      expect(out).toHaveLength(n);
    }
    const free = depsOf(fakeClock(T0)).deps;
    await expect(
      handleScheduled(event, ctx, {
        deps: free,
        targets: targets(9),
        providers: {},
      }),
    ).rejects.toThrow(RangeError);
  });

  it("uses the scheduled day, not now(), for the window", async () => {
    const scheduledTime = AT;
    // now() is the next day: a window taken from it would ingest the wrong day.
    const { deps } = depsOf(fakeClock(AT + 86_400_000));
    const out = await handleScheduled(
      { cron: TIDE_INGEST_CRON, scheduledTime },
      ctx,
      {
        deps,
        providers: { prov: windowSeries() },
        targets: [
          { destinationSlug: "cotijuba", stationId: STATION, provider: "prov" },
        ],
      },
    );
    expect(out[0]).toMatchObject({ kind: "stored" });
    const [row] = await allRows();
    expect(row?.validFrom.getTime()).toBe(
      startOfLocalDay(new Date(scheduledTime), ZONE).getTime(),
    );
  });
});
