import { Window } from "happy-dom";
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

/** An aborted signal whose reason is the explicit `null` native fetch keeps. */
function nullReasonSignal(): AbortSignal {
  const controller = new AbortController();
  controller.abort(null);
  // Guards the premise of the tests below: abort() with no argument is the
  // AbortError case, while abort(null) is the null-reason case.
  expect(controller.signal.reason).toBeNull();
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

  it("removes the exact abort listener it registered after success", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const addListener = vi.spyOn(controller.signal, "addEventListener");
    const removeListener = vi.spyOn(controller.signal, "removeEventListener");
    const fetchSlow = networkFail("slow", { delayMs: 100 });

    const pending = fetchSlow(REQUEST_URL, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(100);
    await pending;

    const registered = addListener.mock.calls.find(
      ([type]) => type === "abort",
    )?.[1];
    expect(registered).toBeTypeOf("function");
    expect(removeListener).toHaveBeenCalledWith("abort", registered);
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

describe("networkFail explicit-null signal semantics", () => {
  // Native fetch treats `init.signal: null` as "no signal" and does not fall
  // back to the Request's signal; only an absent init.signal falls back.
  function abortedRequest(): Request {
    return new Request(REQUEST_URL, {
      signal: abortedSignal(new Error("request signal must be ignored")),
    });
  }

  it("down ignores the Request signal and fails like the network is down", async () => {
    await expect(
      networkFail("down")(abortedRequest(), { signal: null }),
    ).rejects.toBeInstanceOf(TypeError);
  });

  it("slow ignores the Request signal and resolves after its delay", async () => {
    vi.useFakeTimers();
    const pending = networkFail("slow", { delayMs: 10 })(abortedRequest(), {
      signal: null,
    });
    // Attach the handlers now: a wrong implementation rejects synchronously,
    // and an unhandled rejection would obscure the real failure.
    const outcome = pending.then(
      (response) => ({ kind: "resolved" as const, response }),
      (error: unknown) => ({ kind: "rejected" as const, error }),
    );
    await vi.advanceTimersByTimeAsync(10);
    expect(await outcome).toEqual({
      kind: "resolved",
      response: expect.any(Response),
    });
  });

  it("hang ignores the Request signal and stays pending", async () => {
    vi.useFakeTimers();
    let settled = false;
    void networkFail("hang")(abortedRequest(), { signal: null }).then(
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
});

describe("networkFail abort(null) semantics", () => {
  it.each(["down", "slow", "hang"] as const)(
    "rejects a pre-aborted %s request with the null reason",
    async (mode) => {
      await expect(
        networkFail(mode, { delayMs: 5_000 })(REQUEST_URL, {
          signal: nullReasonSignal(),
        }),
      ).rejects.toBeNull();
    },
  );

  it("rejects a pre-aborted Request carrying the null reason", async () => {
    const request = new Request(REQUEST_URL, { signal: nullReasonSignal() });
    await expect(networkFail("hang")(request)).rejects.toBeNull();
  });

  it.each(["slow", "hang"] as const)(
    "rejects an active %s request aborted with null",
    async (mode) => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const pending = networkFail(mode, { delayMs: 5_000 })(REQUEST_URL, {
        signal: controller.signal,
      });
      const assertion = expect(pending).rejects.toBeNull();
      controller.abort(null);
      await assertion;
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(["slow", "hang"] as const)(
    "preserves the caller's exact late-abort reason on %s",
    async (mode) => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const reason = { code: "deadline" };
      const pending = networkFail(mode, { delayMs: 5_000 })(REQUEST_URL, {
        signal: controller.signal,
      });
      const assertion = expect(pending).rejects.toBe(reason);
      controller.abort(reason);
      await assertion;
    },
  );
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

describe("networkFail reads the request signal like native fetch", () => {
  it("reads init.signal only once", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const reason = new Error("first read");
    controller.abort(reason);
    let reads = 0;
    const init: RequestInit = {
      get signal() {
        reads += 1;
        return reads === 1 ? controller.signal : null;
      },
    };

    const pending = networkFail("slow", { delayMs: 10 })(REQUEST_URL, init);
    const outcome = pending.then(
      () => ({ kind: "resolved" as const }),
      (error: unknown) => ({ kind: "rejected" as const, error }),
    );
    await vi.advanceTimersByTimeAsync(10);
    expect(await outcome).toEqual({ kind: "rejected", error: reason });
    expect(reads).toBe(1);
  });

  it("ignores a signal expando on a URL input, like native fetch", async () => {
    // Native fetch treats only a real `Request` as a request: a URL with a
    // `signal` expando is still a URL, and fetching it succeeds. Detection
    // must brand-check Request (realm-independent), not duck-type any object
    // that happens to carry a `signal` property.
    const controller = new AbortController();
    const reason = new Error("URL signal expando must be ignored");
    controller.abort(reason);
    const input = new URL(REQUEST_URL);
    Object.defineProperty(input, "signal", { value: controller.signal });

    const rejection = await networkFail("down")(input).then(
      () => ({ kind: "resolved" as const }),
      (error: unknown) => ({ kind: "rejected" as const, error }),
    );
    expect(rejection).toEqual({
      kind: "rejected",
      error: expect.any(TypeError),
    });
  });

  it("honours a pre-aborted Request from another realm", async () => {
    vi.useFakeTimers();
    const window = new Window();
    try {
      const controller = new window.AbortController();
      const reason = new Error("cross-realm abort");
      controller.abort(reason);
      const request = new window.Request(REQUEST_URL, {
        signal: controller.signal,
      });
      // The premise: a happy-dom Request is not an instanceof the Node realm's
      // Request, so detection must use the realm-independent `[object Request]`
      // brand instead of `instanceof`.
      expect(request instanceof Request).toBe(false);

      let outcome: unknown = "pending";
      void networkFail("hang")(request as unknown as RequestInfo).then(
        () => {
          outcome = "resolved";
        },
        (error: unknown) => {
          outcome = error;
        },
      );
      await vi.advanceTimersByTimeAsync(60_000);
      expect(outcome).toBe(reason);
    } finally {
      window.close();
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

  it("restores idempotently so an early restore cannot undo a later install", () => {
    // Failure class served: a suite restoring in `afterEach` and again in a
    // `finally`, which would remove a later test's installation and silently
    // put the real network back. `restore` may only undo its own install.
    const first = installNetworkFail("down");
    first.restore();
    const second = installNetworkFail("slow", { delayMs: 10 });

    first.restore();
    expect(globalThis.fetch).toBe(second.fetch);

    second.restore();
    expect(globalThis.fetch).toBe(originalFetch);
  });
});
