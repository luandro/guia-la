import { errorEnvelopeSchema } from "@guia-la/contracts";
import { seedDestination } from "@guia-la/db/test-support";
import { describe, expect, it } from "vitest";

import worker, { dispatchScheduled } from "../src/index";
import { TIDE_INGEST_CRON } from "../src/ingest/cron";
import { testBindings } from "./helpers.test-helper";

const ctx = { waitUntil() {}, passThroughOnException() {} } as never;

describe("worker entry", () => {
  it("serves the app with a repository built from env.DB", async () => {
    const { stand } = await testBindings();
    const res = await worker.fetch(
      new Request("https://x.test/v1/meta/build"),
      { DB: stand },
      ctx,
    );
    expect(res.status).toBe(200);
  });

  it("fails closed with a clean 500 envelope when the binding is missing", async () => {
    const res = await worker.fetch(
      new Request("https://x.test/v1/meta/build"),
      {},
      ctx,
    );
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe(
      "internal_error",
    );
    const { code, reason, message } = JSON.parse(text).error;
    expect(`${code} ${reason} ${message}`).not.toMatch(
      /DB|binding|repository/i,
    );
  });
});

describe("worker scheduled entry", () => {
  const event = (cron: string) => ({
    cron,
    scheduledTime: Date.parse("2026-12-31T03:00:00Z"),
  });
  const seedCotijuba = async (stand: Parameters<typeof seedDestination>[0]) =>
    seedDestination(stand, {
      id: "d-cot",
      slug: "cotijuba",
      name: "Cotijuba",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });

  it("runs the ingest for the matching cron against env.DB", async () => {
    const { stand, repo } = await testBindings();
    const d = await seedCotijuba(stand);
    stand.resetInvocation();
    await worker.scheduled(event(TIDE_INGEST_CRON), { DB: stand });
    const scoped = repo.forDestination(d);
    expect(await scoped.tideFetchStatus.bySource("fixture")).toMatchObject({
      status: "ok",
    });
    expect(await scoped.tideObservations.window(1, 8.64e15, 10)).toHaveLength(
      1,
    );
  });

  it("rejects cleanly without env.DB", async () => {
    const error = await worker
      .scheduled(event(TIDE_INGEST_CRON), {} as never)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/binding/i);
  });

  it("an explicit undefined dep never replaces the real clock, timers or log", async () => {
    const { stand, repo } = await testBindings();
    await seedCotijuba(stand);
    // A caller that passes the keys as undefined (an optional object spread)
    // must still get the real defaults, not a crash on deps.now().
    const out = await dispatchScheduled(event(TIDE_INGEST_CRON), repo, {
      now: undefined,
      sleep: undefined,
      timeout: undefined,
      log: undefined,
    });
    expect(out).toHaveLength(1);
  });

  it("an unknown cron does no work", async () => {
    const { stand, repo } = await testBindings();
    const d = await seedCotijuba(stand);
    stand.resetInvocation();
    await worker.scheduled(event("0 0 * * *"), { DB: stand });
    const scoped = repo.forDestination(d);
    expect(await scoped.tideFetchStatus.list()).toEqual([]);
    expect(await scoped.tideObservations.window(1, 8.64e15, 10)).toEqual([]);
  });
});
