import { describe, expect, it } from "vitest";

import type { DestinationData } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { networkFail } from "@guia-la/testing/network";

import {
  LOAD_DEADLINE_MS,
  initialJourneyState,
  journeyReducer,
} from "../../../apps/app/src/state/journey";

/**
 * Trap `legacy-60-spinner` (legacy issue #60).
 *
 * Failure class: an async view with no deadline, error or retry, so a slow or
 * down backend leaves an infinite spinner. The honest behaviours this trap
 * guards are all in the journey state machine:
 *
 * - a failed load reaches `error` carrying a message;
 * - a load that never settles is bounded by LOAD_DEADLINE_MS and becomes a
 *   timeout error, never an endless `loading`;
 * - retry leaves the error and starts a new attempt.
 *
 * It asserts behaviour, not a mocked success: the backend-down case goes
 * through the real `networkFail` harness and the real reducer.
 */

const cotijuba: DestinationData = {
  destination: loadFixture("cotijuba", "destination"),
  categories: loadFixture("cotijuba", "categories"),
  places: loadFixture("cotijuba", "places"),
};

describe("legacy-60-spinner (#60: async view has no deadline, error or retry)", () => {
  it("a backend-down load becomes the error state, not a spinner", async () => {
    const down = networkFail("down");
    let state = initialJourneyState();
    try {
      await down("https://example.test/places.json");
    } catch (error) {
      state = journeyReducer(state, {
        type: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
    expect(state.status).toBe("error");
    expect(state.error?.kind).toBe("load");
    if (state.error?.kind !== "load") throw new Error("expected a load error");
    expect(state.error.message).toMatch(/Failed to fetch/);
  });

  it("a hanging load is bounded by the deadline and becomes a timeout", () => {
    // The deadline is a real bound, not a very large number: the legacy #60
    // view had no bound at all.
    expect(Number.isFinite(LOAD_DEADLINE_MS)).toBe(true);
    expect(LOAD_DEADLINE_MS).toBeGreaterThan(0);
    expect(LOAD_DEADLINE_MS).toBeLessThanOrEqual(8_000);

    let state = initialJourneyState();
    expect(state.status).toBe("loading");
    state = journeyReducer(state, { type: "deadlineExceeded" });
    expect(state.status).toBe("error");
    expect(state.error).toEqual({ kind: "timeout" });
  });

  it("retry leaves the error and starts a new attempt", () => {
    let state = initialJourneyState();
    state = journeyReducer(state, {
      type: "failed",
      message: "places file invalid",
    });
    state = journeyReducer(state, { type: "retry" });
    expect(state.status).toBe("loading");
    expect(state.attempt).toBe(1);
    expect(state.error).toBeUndefined();
  });

  it("a successful retry reaches the loaded list (fixtures are real data)", () => {
    let state = initialJourneyState();
    state = journeyReducer(state, {
      type: "failed",
      message: "places file invalid",
    });
    state = journeyReducer(state, { type: "retry" });
    state = journeyReducer(state, { type: "loaded", data: cotijuba });
    expect(state.status).toBe("loaded");
    expect(state.data?.places).toHaveLength(7);
  });

  it("an empty list is an explained empty state, never a spinner over nothing", () => {
    let state = initialJourneyState();
    state = journeyReducer(state, {
      type: "loaded",
      data: { ...cotijuba, places: [] },
    });
    expect(state.status).toBe("empty");
  });
});
