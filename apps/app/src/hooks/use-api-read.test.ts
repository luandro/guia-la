import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  API_READ_DEADLINE_MS,
  type ApiReadState,
  startApiReadAttempt,
} from "./use-api-read";

/**
 * One bounded API read attempt (spec mvp-cotijuba 4). The attempt driver is
 * extracted from the hook, as startJourneyAttempt is, so the deadline,
 * cancellation and retry wiring are unit-testable with fake timers.
 * use-api-read.dom.test.tsx covers the hook around it.
 */

function deferred() {
  let resolve!: (value: string) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const hanging = () => new Promise<string>(() => {});

describe("startApiReadAttempt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("turns a read that has not settled in 5 s into the timeout error", async () => {
    expect(API_READ_DEADLINE_MS).toBe(5_000);
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(hanging, settle);

    await vi.advanceTimersByTimeAsync(API_READ_DEADLINE_MS - 1);
    expect(settle).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith({
      status: "error",
      error: { kind: "timeout" },
    });
    cancel();
  });

  it("settles loaded when the read resolves in time", async () => {
    const answer = deferred();
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(() => answer.promise, settle);

    answer.resolve("boats");
    await vi.advanceTimersByTimeAsync(0);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith({ status: "loaded", data: "boats" });
    cancel();
  });

  it("clears the deadline once the read settled: no late timeout", async () => {
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(() => Promise.resolve("boats"), settle);

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(API_READ_DEADLINE_MS * 2);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith({ status: "loaded", data: "boats" });
    cancel();
  });

  it("settles failed with the read's message when it rejects", async () => {
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(
      () => Promise.reject(new Error("network error")),
      settle,
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(settle).toHaveBeenCalledWith({
      status: "error",
      error: { kind: "failed", message: "network error" },
    });
    cancel();
  });

  it("settles failed when the read throws synchronously (no unhandled rejection)", async () => {
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(() => {
      throw new Error("unsafe path parameter");
    }, settle);

    await vi.advanceTimersByTimeAsync(0);
    expect(settle).toHaveBeenCalledWith({
      status: "error",
      error: { kind: "failed", message: "unsafe path parameter" },
    });
    cancel();
  });

  it("ignores an answer that lands after the deadline", async () => {
    const answer = deferred();
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(() => answer.promise, settle);
    await vi.advanceTimersByTimeAsync(API_READ_DEADLINE_MS);
    expect(settle).toHaveBeenCalledWith({
      status: "error",
      error: { kind: "timeout" },
    });

    answer.resolve("too late");
    await vi.advanceTimersByTimeAsync(0);
    expect(settle).toHaveBeenCalledTimes(1);
    cancel();
  });

  it("clears the deadline when the attempt is cancelled (unmount, retry or a new input)", async () => {
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    startApiReadAttempt(hanging, settle)();

    await vi.advanceTimersByTimeAsync(API_READ_DEADLINE_MS * 2);
    expect(settle).not.toHaveBeenCalled();
  });

  it("never settles an answer that lands after cancellation", async () => {
    const answer = deferred();
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(() => answer.promise, settle);

    cancel();
    answer.resolve("too late");
    await vi.advanceTimersByTimeAsync(0);
    expect(settle).not.toHaveBeenCalled();
  });

  it("does not start a read for an attempt cancelled before it begins", async () => {
    const read = vi.fn(() => Promise.resolve("boats"));
    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(read, settle);
    cancel();

    await vi.advanceTimersByTimeAsync(API_READ_DEADLINE_MS);
    expect(read).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });

  it("runs the read again for a new attempt (retry wiring)", async () => {
    const read = vi.fn(() => Promise.resolve("boats"));
    const cancelOne = startApiReadAttempt(read, vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    cancelOne();

    const settle = vi.fn<(state: ApiReadState<string>) => void>();
    const cancel = startApiReadAttempt(read, settle);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect(settle).toHaveBeenCalledWith({ status: "loaded", data: "boats" });
    cancel();
  });
});
