// The made-up request at start-up (issue #305, src/rehearse.ts): it must stay
// within what a starting Worker may do, leave nothing behind, and never keep
// the Worker from starting.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { rehearse } from "../src/rehearse";

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.doUnmock("../src/rehearse");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the rehearsal", () => {
  it("gets as far as the second database read", async () => {
    expect(await rehearse()).toBe("read");
  });

  it("asks no network, timer, random number or answer, and logs nothing", async () => {
    const refused = (name: string) =>
      vi.fn(() => {
        throw new Error(`${name} at start-up`);
      });
    const used = {
      fetch: refused("fetch"),
      setTimeout: refused("setTimeout"),
      setInterval: refused("setInterval"),
      Response: refused("Response"),
    };
    for (const [name, stub] of Object.entries(used)) vi.stubGlobal(name, stub);
    const random = [
      vi.spyOn(crypto, "randomUUID").mockImplementation(refused("randomUUID")),
      vi
        .spyOn(crypto, "getRandomValues")
        .mockImplementation(refused("getRandomValues")),
      vi.spyOn(Math, "random").mockImplementation(refused("random")),
    ];
    vi.spyOn(Date, "now").mockReturnValue(0);
    const logs = [vi.spyOn(console, "error"), vi.spyOn(console, "log")];
    expect(await rehearse()).toBe("read");
    for (const stub of [...Object.values(used), ...random, ...logs]) {
      expect(stub).not.toHaveBeenCalled();
    }
  });
});

describe("the Worker entry", () => {
  it("rehearses once while it starts", async () => {
    const spy = vi.fn(async () => "read");
    vi.doMock("../src/rehearse", () => ({ rehearse: spy }));
    await import("../src/index");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["fails", () => Promise.reject(new Error("no rehearsal"))],
    ["never ends", () => new Promise(() => {})],
  ])("starts and answers even when the rehearsal %s", async (_, rehearsal) => {
    vi.doMock("../src/rehearse", () => ({ rehearse: rehearsal }));
    const { default: worker } = await import("../src/index");
    const res = await worker.fetch(
      new Request("https://x.test/v1/meta/build"),
      { DB: { prepare: () => null, batch: async () => [] } },
      { waitUntil() {}, passThroughOnException() {}, props: {} } as never,
    );
    expect(res.status).toBe(200);
  });
});
