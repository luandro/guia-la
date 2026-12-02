import { afterEach, describe, expect, it, vi } from "vitest";

import { installNetworkFail, networkFail } from "./network";

const originalFetch = globalThis.fetch;
const REQUEST_URL = "https://api.test/places";

afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = originalFetch;
});

function abortedSignal(reason?: unknown): AbortSignal {
  const controller = new AbortController();
  controller.abort(reason);
  return controller.signal;
}

describe("networkFail down", () => {
  it("rejects with a TypeError like a real network failure", async () => {
    const fetchDown = networkFail("down");
    await expect(fetchDown(REQUEST_URL)).rejects.toBeInstanceOf(TypeError);
  });
});

describe("networkFail slow", () => {
  it("resolves the given Response only after the delay", async () => {
    vi.useFakeTimers();
    const response = new Response("SLOW-BODY", { status: 200 });
    const fetchSlow = networkFail("slow", { delayMs: 500, response });

    let settled = false;
    const pending = fetchSlow(REQUEST_URL).then((result) => {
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

  it("serves every invocation its own readable body", async () => {
    vi.useFakeTimers();
    const template = new Response("body", { status: 200 });
    const fetchSlow = networkFail("slow", { delayMs: 10, response: template });

    const first = fetchSlow(REQUEST_URL);
    await vi.advanceTimersByTimeAsync(10);
    const second = fetchSlow(REQUEST_URL);
    await vi.advanceTimersByTimeAsync(10);

    expect(await (await first).text()).toBe("body");
    expect(await (await second).text()).toBe("body");
    expect(template.bodyUsed).toBe(false);
  });

  it("accepts a response factory and calls it per invocation", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchSlow = networkFail("slow", {
      delayMs: 10,
      response: () => {
        calls += 1;
        return new Response(`body-${calls}`, { status: 200 });
      },
    });

    const first = fetchSlow(REQUEST_URL);
    await vi.advanceTimersByTimeAsync(10);
    const second = fetchSlow(REQUEST_URL);
    await vi.advanceTimersByTimeAsync(10);

    expect(calls).toBe(2);
    expect(await (await first).text()).toBe("body-1");
    expect(await (await second).text()).toBe("body-2");
  });

  it("rejects with an AbortError when the signal aborts first", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetchSlow = networkFail("slow", { delayMs: 1_000 });

    const pending = fetchSlow(REQUEST_URL, { signal: controller.signal });
    const assertion = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    });
    controller.abort();
    await assertion;
    vi.advanceTimersByTime(5_000);
  });

  it("removes the abort listener after a successful request", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, "removeEventListener");
    const fetchSlow = networkFail("slow", { delayMs: 100 });

    const pending = fetchSlow(REQUEST_URL, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(100);
    await pending;

    expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no pending timer after an abort", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetchSlow = networkFail("slow", { delayMs: 5_000 });

    const pending = fetchSlow(REQUEST_URL, { signal: controller.signal });
    const assertion = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    });
    controller.abort();
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("networkFail hang", () => {
  it("never settles without a signal", async () => {
    vi.useFakeTimers();
    const fetchHang = networkFail("hang");
    let settled = false;
    void fetchHang(REQUEST_URL).then(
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
    const pending = fetchHang(REQUEST_URL, { signal: controller.signal });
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
      fetchHang(REQUEST_URL, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("networkFail abort compatibility with native fetch", () => {
  it("aborts a hanging request whose signal arrives on the Request", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetchHang = networkFail("hang");
    const request = new Request(REQUEST_URL, { signal: controller.signal });
    const pending = fetchHang(request);
    const assertion = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    });

    await vi.advanceTimersByTimeAsync(5_000);
    controller.abort();
    await assertion;
  });

  it("aborts a slow request whose signal arrives on the Request", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fetchSlow = networkFail("slow", { delayMs: 5_000 });
    const request = new Request(REQUEST_URL, { signal: controller.signal });
    const pending = fetchSlow(request);
    const assertion = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    });

    controller.abort();
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["down", "slow", "hang"] as const)(
    "rejects a pre-aborted %s request",
    async (mode) => {
      await expect(
        networkFail(mode, { delayMs: 5_000 })(REQUEST_URL, {
          signal: abortedSignal(),
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
    },
  );

  it("rejects a pre-aborted signal carried by the Request", async () => {
    const request = new Request(REQUEST_URL, {
      signal: abortedSignal(),
    });
    await expect(networkFail("hang")(request)).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("preserves the abort reason like native fetch", async () => {
    const reason = new Error("request deadline exceeded");
    for (const mode of ["down", "slow", "hang"] as const) {
      await expect(
        networkFail(mode)(REQUEST_URL, { signal: abortedSignal(reason) }),
      ).rejects.toBe(reason);
    }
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
