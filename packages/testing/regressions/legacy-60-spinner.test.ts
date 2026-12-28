import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DestinationData, Result } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { networkFail } from "@guia-la/testing/network";

import { startJourneyAttempt } from "../../../apps/app/src/hooks/use-destination";
import {
  LOAD_DEADLINE_MS,
  type JourneyAction,
  type JourneyState,
  initialJourneyState,
  journeyReducer,
} from "../../../apps/app/src/state/journey";

// The hook module pulls in the fixture seam and the online listeners; the
// attempt driver under test does not use them, so both are stubbed to keep
// this a pure-logic test. The seam is driven by the load passed in, never by
// a mocked successful result.
vi.mock("@/data/destination", () => ({ getJourneyDataset: vi.fn() }));
vi.mock("@/lib/net", () => ({
  isOnline: () => true,
  subscribeOnline: () => () => {},
}));

/**
 * Trap `legacy-60-spinner` (legacy issue #60).
 *
 * Failure class: an async view with no deadline, error or retry, so a slow or
 * down backend leaves an infinite spinner. The honest behaviours this trap
 * guards are the production attempt driver (`startJourneyAttempt`) feeding the
 * real journey reducer:
 *
 * - a backend-down load becomes the visible load error;
 * - a load that never settles is bounded by LOAD_DEADLINE_MS and becomes a
 *   timeout error at the deadline, never an endless `loading`;
 * - retry leaves the error and starts a new attempt;
 * - a resolved load reaches the list, and an empty list is explained.
 *
 * The load side is `networkFail("down")` / `networkFail("hang")`, not a
 * manually dispatched failure: if the attempt's timer stops dispatching
 * `deadlineExceeded`, the hanging-load test fails.
 */

const cotijuba: DestinationData = {
  destination: loadFixture("cotijuba", "destination"),
  categories: loadFixture("cotijuba", "categories"),
  places: loadFixture("cotijuba", "places"),
};

const okResult: Result<DestinationData> = { ok: true, value: cotijuba };

/** The attempt's dispatch feeding the real reducer, as the hook wires it. */
function reducerDriver() {
  let state: JourneyState = initialJourneyState();
  const dispatch = (action: JourneyAction) => {
    state = journeyReducer(state, action);
  };
  return {
    dispatch,
    get state() {
      return state;
    },
  };
}

/** Wrap a fetch failure as a load that never produces a Result. */
function failAsLoad(
  fail: ReturnType<typeof networkFail>,
): () => Promise<Result<DestinationData>> {
  return () => fail("https://example.test/places.json").then(() => okResult);
}

describe("legacy-60-spinner (#60: async view has no deadline, error or retry)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a backend-down load becomes the error state, not a spinner", async () => {
    const driver = reducerDriver();
    const cancel = startJourneyAttempt(
      failAsLoad(networkFail("down")),
      driver.dispatch,
    );
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(driver.state.status).toBe("error");
      expect(driver.state.error?.kind).toBe("load");
      if (driver.state.error?.kind !== "load") {
        throw new Error("expected a load error");
      }
      expect(driver.state.error.message).toMatch(/Failed to fetch/);
    } finally {
      cancel();
    }
  });

  it("a hanging load stays loading until the deadline, then becomes a timeout", () => {
    const driver = reducerDriver();
    const cancel = startJourneyAttempt(
      failAsLoad(networkFail("hang")),
      driver.dispatch,
    );
    try {
      expect(driver.state.status).toBe("loading");

      // Still loading one millisecond before the production deadline: the
      // bound is the driver's own timer, not a constant read by the test.
      vi.advanceTimersByTime(LOAD_DEADLINE_MS - 1);
      expect(driver.state.status).toBe("loading");

      vi.advanceTimersByTime(1);
      expect(driver.state.status).toBe("error");
      expect(driver.state.error).toEqual({ kind: "timeout" });
      expect(driver.state.data).toBeUndefined();
    } finally {
      cancel();
    }
  });

  it("retry leaves the timeout error and returns to loading", () => {
    const driver = reducerDriver();
    const cancelHang = startJourneyAttempt(
      failAsLoad(networkFail("hang")),
      driver.dispatch,
    );
    try {
      vi.advanceTimersByTime(LOAD_DEADLINE_MS);
      expect(driver.state.error).toEqual({ kind: "timeout" });

      driver.dispatch({ type: "retry" });
      expect(driver.state.status).toBe("loading");
      expect(driver.state.attempt).toBe(1);
      expect(driver.state.error).toBeUndefined();
    } finally {
      cancelHang();
    }
  });

  it("a successful attempt after retry reaches the loaded list", async () => {
    const driver = reducerDriver();
    const cancelDown = startJourneyAttempt(
      failAsLoad(networkFail("down")),
      driver.dispatch,
    );
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(driver.state.status).toBe("error");
    } finally {
      cancelDown();
    }

    driver.dispatch({ type: "retry" });
    const cancelLoaded = startJourneyAttempt(() => okResult, driver.dispatch);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(driver.state.status).toBe("loaded");
      expect(driver.state.data?.places).toHaveLength(10);
    } finally {
      cancelLoaded();
    }
  });

  it("an empty list is an explained empty state, never a spinner over nothing", async () => {
    const driver = reducerDriver();
    const cancel = startJourneyAttempt(
      () => ({ ok: true, value: { ...cotijuba, places: [] } }),
      driver.dispatch,
    );
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(driver.state.status).toBe("empty");
      expect(driver.state.data?.places).toHaveLength(0);
    } finally {
      cancel();
    }
  });
});
