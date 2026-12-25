// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

import {
  API_READ_DEADLINE_MS,
  type ApiReadReader,
  type ApiReadState,
  useApiRead,
} from "./use-api-read";

// The app declares no type package for react-dom, so the server renderer is
// loaded untyped, the way journey-ui.test.ts loads it.
const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

/**
 * useApiRead (spec mvp-cotijuba 4): one read per input, bounded at 5 s, with
 * retry. An answer that is late, or belongs to a previous attempt or input,
 * never reaches the screen. The probe prints the hook's state as JSON, so
 * every assertion reads what React rendered. use-api-read.test.ts covers the
 * attempt driver underneath on its own.
 */

type Handle = ReturnType<typeof renderWithTheme>;

function Probe({
  input,
  read,
}: {
  input: string;
  read: ApiReadReader<string> | null;
}) {
  const { state, retry } = useApiRead(input, read);
  return (
    <>
      <output>{JSON.stringify(state)}</output>
      <button onClick={retry} />
    </>
  );
}

/** A read the test settles by hand. */
function deferred() {
  let resolve!: (value: string) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function stateOf(handle: Handle): ApiReadState<string> {
  const output = handle.container.querySelector("output");
  return JSON.parse(output?.textContent ?? "null") as ApiReadState<string>;
}

function retry(handle: Handle) {
  const button = handle.container.querySelector("button");
  expect(button).not.toBeNull();
  act(() => {
    (button as HTMLElement).click();
  });
}

/** Flush the attempt's promise continuation and the render it causes. */
async function settle(): Promise<void> {
  for (let tick = 0; tick < 3; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("useApiRead", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("warns once per failed attempt, including a failed retry, without logging response text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const read = vi.fn(() =>
      Promise.reject(
        new Error("API 503 internal_error: private response (request req-1)"),
      ),
    );
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      await settle();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenLastCalledWith(
        "Could not load API read:",
        "API 503 internal_error (request req-1)",
      );
      handle.rerender(<Probe input="en" read={read} />);
      expect(warn).toHaveBeenCalledTimes(1);
      retry(handle);
      await settle();
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      handle.unmount();
      warn.mockRestore();
    }
  });

  it("names a request that never reached the API in the log line: status 0", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // The client answers a failed request with status 0 and the catalog's
    // internal_error (api.test.ts: "0 internal_error: network error").
    const read = vi.fn(() =>
      Promise.reject(
        new Error("API 0 internal_error: network error (request unknown)"),
      ),
    );
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      await settle();
      expect(stateOf(handle)).toEqual({
        status: "error",
        error: {
          kind: "failed",
          message: "API 0 internal_error: network error (request unknown)",
        },
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenLastCalledWith(
        "Could not load API read:",
        "API 0 internal_error (request unknown)",
      );
    } finally {
      handle.unmount();
      warn.mockRestore();
    }
  });

  it("does not warn for success", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const handle = renderWithTheme(
      <Probe input="en" read={() => Promise.resolve("ok")} />,
    );
    try {
      await settle();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      handle.unmount();
      warn.mockRestore();
    }
  });

  it.each(["pt-BR", "en/route-2"])(
    "does not warn for a rejected answer after changing input to %s",
    async (next) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const first = deferred();
      const second = deferred();
      const read = vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const handle = renderWithTheme(<Probe input="en" read={read} />);
      try {
        await settle();
        handle.rerender(<Probe input={next} read={read} />);
        await settle();
        first.reject(new Error("late"));
        await settle();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        handle.unmount();
        warn.mockRestore();
      }
    },
  );

  it("holds the loading state and makes no call during a static render", () => {
    // A static export renders without effects: the raw HTML is the loading
    // state and no request goes out (spec mvp-cotijuba 6).
    const read = vi.fn(() => Promise.resolve("boats"));
    const html = renderToStaticMarkup(<Probe input="en" read={read} />);
    expect(read).not.toHaveBeenCalled();
    expect(html).toContain("loading");
    expect(html).not.toContain("boats");
  });

  it("is loading first and shows the data once the read settles", async () => {
    const read = vi.fn(() => Promise.resolve("boats"));
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      expect(stateOf(handle)).toEqual({ status: "loading" });
      await settle();
      expect(read).toHaveBeenCalledTimes(1);
      expect(stateOf(handle)).toEqual({ status: "loaded", data: "boats" });
    } finally {
      handle.unmount();
    }
  });

  it("turns a read still pending at 5 s into the timeout error; a late answer changes nothing", async () => {
    expect(API_READ_DEADLINE_MS).toBe(5_000);
    const answer = deferred();
    const read = vi.fn(() => answer.promise);
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      await settle();
      await advance(API_READ_DEADLINE_MS - 1);
      expect(stateOf(handle)).toEqual({ status: "loading" });

      await advance(1);
      expect(stateOf(handle)).toEqual({
        status: "error",
        error: { kind: "timeout" },
      });

      act(() => {
        answer.resolve("too late");
      });
      await settle();
      expect(stateOf(handle)).toEqual({
        status: "error",
        error: { kind: "timeout" },
      });
    } finally {
      handle.unmount();
    }
  });

  it("shows a failed read as an error, and retry returns to loading at once", async () => {
    const answer = deferred();
    const read = vi.fn(() => answer.promise);
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      await settle();
      act(() => {
        answer.reject(new Error("network error"));
      });
      await settle();
      expect(stateOf(handle)).toEqual({
        status: "error",
        error: { kind: "failed", message: "network error" },
      });

      retry(handle);
      expect(stateOf(handle)).toEqual({ status: "loading" });
    } finally {
      handle.unmount();
    }
  });

  it("retry runs a second read, and the first attempt's late answer stays ignored", async () => {
    const first = deferred();
    const second = deferred();
    const read = vi
      .fn<ApiReadReader<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      await settle();
      await advance(API_READ_DEADLINE_MS);
      expect(stateOf(handle)).toEqual({
        status: "error",
        error: { kind: "timeout" },
      });

      retry(handle);
      await settle();
      expect(read).toHaveBeenCalledTimes(2);
      expect(stateOf(handle)).toEqual({ status: "loading" });

      // The timed-out read answers now: its attempt is over.
      act(() => {
        first.resolve("stale");
      });
      await settle();
      expect(stateOf(handle)).toEqual({ status: "loading" });

      act(() => {
        second.resolve("fresh");
      });
      await settle();
      expect(stateOf(handle)).toEqual({ status: "loaded", data: "fresh" });
    } finally {
      handle.unmount();
    }
  });

  it.each([
    ["a new locale", "pt-BR"],
    ["a new route", "en/route-2"],
  ])(
    "reads again for %s and ignores the previous input's answer",
    async (_change, next) => {
      const first = deferred();
      const second = deferred();
      const read = vi
        .fn<ApiReadReader<string>>()
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const handle = renderWithTheme(<Probe input="en" read={read} />);
      try {
        await settle();
        handle.rerender(<Probe input={next} read={read} />);
        // The new input is loading at once, before its own read starts.
        expect(stateOf(handle)).toEqual({ status: "loading" });
        await settle();
        expect(read).toHaveBeenCalledTimes(2);

        // The read for the screen left behind answers now.
        act(() => {
          first.resolve("stale");
        });
        await settle();
        expect(stateOf(handle)).toEqual({ status: "loading" });

        act(() => {
          second.resolve("fresh");
        });
        await settle();
        expect(stateOf(handle)).toEqual({ status: "loaded", data: "fresh" });
      } finally {
        handle.unmount();
      }
    },
  );

  it("never shows the previous input's data under a new input", async () => {
    const read = vi
      .fn<ApiReadReader<string>>()
      .mockReturnValueOnce(Promise.resolve("boats in en"))
      .mockReturnValueOnce(new Promise<string>(() => {}));
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      await settle();
      expect(stateOf(handle)).toEqual({
        status: "loaded",
        data: "boats in en",
      });

      handle.rerender(<Probe input="pt-BR" read={read} />);
      expect(stateOf(handle)).toEqual({ status: "loading" });
      await settle();
      expect(stateOf(handle)).toEqual({ status: "loading" });
    } finally {
      handle.unmount();
    }
  });

  it("is loading again after going back to an earlier input, until that read settles", async () => {
    const first = deferred();
    const second = deferred();
    const third = deferred();
    const read = vi
      .fn<ApiReadReader<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const handle = renderWithTheme(<Probe input="en" read={read} />);
    try {
      await settle();
      act(() => {
        first.resolve("boats, first read");
      });
      await settle();
      expect(stateOf(handle)).toEqual({
        status: "loaded",
        data: "boats, first read",
      });

      handle.rerender(<Probe input="pt-BR" read={read} />);
      await settle();
      expect(read).toHaveBeenCalledTimes(2);

      // Back to en, whose first answer is the last one that settled. That
      // answer belongs to a cancelled read, so en is loading at once.
      handle.rerender(<Probe input="en" read={read} />);
      expect(stateOf(handle)).toEqual({ status: "loading" });
      await settle();
      expect(read).toHaveBeenCalledTimes(3);
      expect(stateOf(handle)).toEqual({ status: "loading" });

      // The read for the input in between answers now: it is not en's.
      act(() => {
        second.resolve("barcos, second read");
      });
      await settle();
      expect(stateOf(handle)).toEqual({ status: "loading" });

      act(() => {
        third.resolve("boats, third read");
      });
      await settle();
      expect(stateOf(handle)).toEqual({
        status: "loaded",
        data: "boats, third read",
      });

      // A rerender with the same input keeps that answer and starts no read.
      const again = vi.fn(() => Promise.resolve("boats, fourth read"));
      handle.rerender(<Probe input="en" read={again} />);
      await settle();
      expect(again).not.toHaveBeenCalled();
      expect(stateOf(handle)).toEqual({
        status: "loaded",
        data: "boats, third read",
      });
    } finally {
      handle.unmount();
    }
  });

  it("is the error state at once when the build has no API to read", async () => {
    // Unset APP_API_URL on native means there is no API (spec mvp-cotijuba 3).
    const handle = renderWithTheme(<Probe input="en" read={null} />);
    try {
      expect(stateOf(handle)).toEqual({
        status: "error",
        error: { kind: "unavailable" },
      });
      await settle();
      expect(stateOf(handle)).toEqual({
        status: "error",
        error: { kind: "unavailable" },
      });
    } finally {
      handle.unmount();
    }
  });
});
