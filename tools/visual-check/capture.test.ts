import { afterEach, describe, expect, it, vi } from "vitest";

import { clippedScrollers, prepareRendering } from "./capture.mjs";

// A phone-size page, as measureVerticalScrollers reports it: 844px high, with
// the app's bottom bar in the last 74px.
const VIEWPORT = 844;
const BAR = { top: 770, bottom: VIEWPORT };

function page(bottom: number, bottomBar: typeof BAR | null) {
  return {
    viewportHeight: VIEWPORT,
    bottomBar,
    scrollers: [
      { label: "places-list", scrollHeight: 1735, clientHeight: 770, bottom },
    ],
  };
}

function names(state: ReturnType<typeof page>) {
  return clippedScrollers(state).map(({ label }) => label);
}

describe("clippedScrollers", () => {
  it("lets a page end where the bottom bar starts", () => {
    expect(names(page(770, BAR))).toEqual([]);
  });

  it("catches a page that ends above the bottom bar", () => {
    expect(names(page(700, BAR))).toEqual(["places-list"]);
  });

  it("wants a page with no bottom bar to reach the viewport's bottom", () => {
    expect(names(page(VIEWPORT, null))).toEqual([]);
    expect(names(page(770, null))).toEqual(["places-list"]);
  });

  it("makes no room for a bar that is not at the viewport's bottom", () => {
    expect(names(page(400, { top: 400, bottom: 474 }))).toEqual([
      "places-list",
    ]);
  });
});

describe("prepareRendering", () => {
  afterEach(() => vi.unstubAllGlobals());

  // Chromium starts no download for a lazy image far below the viewport, and
  // its decode() then stays pending.
  it("does not wait forever for a lazy photo below the fold", async () => {
    const photo = {
      loading: "lazy",
      decode() {
        return this.loading === "lazy"
          ? new Promise<void>(() => {})
          : Promise.resolve();
      },
    };
    vi.stubGlobal("document", {
      getElementById: () => ({}),
      fonts: { ready: Promise.resolve() },
      images: [photo],
    });
    const fakePage = {
      evaluate: (run: (argument: unknown) => unknown, argument: unknown) =>
        Promise.resolve(run(argument)),
    };

    const outcome = await Promise.race([
      prepareRendering(fakePage).then(() => "ready"),
      new Promise((resolve) => setTimeout(() => resolve("still waiting"), 50)),
    ]);

    expect(outcome).toBe("ready");
  });
});
