// The scheduled entry reads CF_PLAN from env and the plan decides runIngest's
// target cap (07-14). dispatchScheduled forwards only the plan, so the targets
// seam is added onto handleScheduled here; everything below it (the entry, the
// deps merge, runIngest and the cap) is the real code.
import { describe, expect, it, vi } from "vitest";

import { TIDE_INGEST_CRON } from "../src/ingest/cron";
import worker from "../src/index";
import { testBindings } from "./helpers.test-helper";

const state = vi.hoisted(() => ({ targets: 9 }));

vi.mock("../src/scheduled", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/scheduled")>();
  return {
    ...actual,
    handleScheduled: (
      event: Parameters<typeof actual.handleScheduled>[0],
      ctx: Parameters<typeof actual.handleScheduled>[1],
      opts: Parameters<typeof actual.handleScheduled>[2],
    ) =>
      actual.handleScheduled(event, ctx, {
        ...opts,
        // Unknown slugs skip after one read each: cheap real targets.
        targets: Array.from({ length: state.targets }, (_, i) => ({
          destinationSlug: "nowhere",
          stationId: "st-" + i,
          provider: "fixture",
        })),
        providers: {},
      }),
  };
});

const event = {
  cron: TIDE_INGEST_CRON,
  scheduledTime: Date.parse("2026-12-31T03:00:00Z"),
};

async function run(bindings: Record<string, unknown>) {
  const { stand } = await testBindings();
  return worker.scheduled(event, { DB: stand, ...bindings } as never);
}

describe("the scheduled entry and the plan flag", () => {
  it("CF_PLAN paid admits 9 and 12 targets and refuses 13", async () => {
    state.targets = 9;
    expect(await run({ CF_PLAN: "paid" })).toHaveLength(9);
    state.targets = 12;
    expect(await run({ CF_PLAN: "paid" })).toHaveLength(12);
    state.targets = 13;
    await expect(run({ CF_PLAN: "paid" })).rejects.toThrow(RangeError);
  });

  it("no CF_PLAN reads free and refuses 9", async () => {
    state.targets = 9;
    await expect(run({})).rejects.toThrow(RangeError);
  });

  it("an unknown CF_PLAN reads free and refuses 9", async () => {
    state.targets = 9;
    await expect(run({ CF_PLAN: "pro" })).rejects.toThrow(RangeError);
  });
});
