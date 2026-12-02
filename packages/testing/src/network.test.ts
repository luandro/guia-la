import { afterEach, describe, expect, it, vi } from "vitest";

import { installNetworkFail, networkFail } from "./index";

const originalFetch = globalThis.fetch;

afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = originalFetch;
});

describe("networkFail down", () => {
  it("rejects with a TypeError like a real network failure", async () => {
    const fetchDown = networkFail("down");
    await expect(fetchDown("https://api.test/places")).rejects.toBeInstanceOf(
      TypeError,
    );
  });
});

describe("networkFail slow", () => {
  it("resolves the given Response only after the delay", async () => {
    vi.useFakeTimers();
    const response = new Response("SLOW-BODY", { status: 200 });
    const fetchSlow = networkFail("slow", { delayMs: 500, response });

    let settled = false;
    const pending = fetchSlow("https://api.test/places").then((result) => {
      settled = true;
      return result;
    });

    await vi.advanceTimersByTimeAsync(499);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(settled).toBe(true);
    expect(result.status).toBe(200);
    expect(await result.text()).toBe("SLOW-BODY");
  });

  it("rejects with an AbortError when the signal aborts first", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetchSlow = networkFail("slow", { delayMs: 1_000 });

    const pending = fetchSlow("https://api.test/places", {
      signal: controller.signal,
    });
    const assertion = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    });
    controller.abort();
    await assertion;
    vi.advanceTimersByTime(5_000);
  });
});

describe("networkFail hang", () => {
  it("never settles without a signal", async () => {
    vi.useFakeTimers();
    const fetchHang = networkFail("hang");
    let settled = false;
    void fetchHang("https://api.test/places").then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
  });

  it("rejects with an AbortError DOMException when aborted", async () => {
    const controller = new AbortController();
    const fetchHang = networkFail("hang");
    const pending = fetchHang("https://api.test/places", {
      signal: controller.signal,
    });
    const assertion = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    });
    controller.abort();
    await assertion;
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchHang = networkFail("hang");
    await expect(
      fetchHang("https://api.test/places", { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("installNetworkFail", () => {
  it("replaces globalThis.fetch and restores the original", async () => {
    const { fetch: installed, restore } = installNetworkFail("down");
    expect(globalThis.fetch).toBe(installed);
    await expect(globalThis.fetch("https://api.test")).rejects.toBeInstanceOf(
      TypeError,
    );
    restore();
    expect(globalThis.fetch).toBe(originalFetch);
  });
});
