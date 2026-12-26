import type { ApiClient } from "@guia-la/api-client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SYNTHETIC_SERVICES } from "./fixture";
import { DEFAULT_TIMEOUT_MS, loadLocalServices } from "./load";

type List = ApiClient["listLocalServices"];
const meta = {
  destination: "cotijuba",
  locale: "pt-BR",
  fallback: false,
  generated_at: "2026-12-19T12:00:00.000Z",
  source: "d1",
  valid_until: null,
  cache: "public-short",
} as const;
const client = (list: List) => ({ listLocalServices: list });
const failure = (status: number) => ({
  ok: false as const,
  status,
  error: {
    code: "internal_error" as const,
    reason: "internal_error",
    message: "x",
    requestId: "r",
  },
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadLocalServices", () => {
  it("returns the directory with the server's generated_at", async () => {
    const list = vi.fn<List>(async () => ({
      ok: true,
      data: SYNTHETIC_SERVICES,
      meta,
    }));
    await expect(
      loadLocalServices(client(list), {
        destination: "cotijuba",
        locale: "pt-BR",
        category: "moto-taxi",
      }),
    ).resolves.toEqual({
      state: "ready",
      services: SYNTHETIC_SERVICES,
      fetchedAt: meta.generated_at,
    });
    expect(list).toHaveBeenCalledWith(
      { slug: "cotijuba" },
      { locale: "pt-BR", category: "moto-taxi", limit: "100" },
    );
  });

  it("is an honest empty state, never fabricated rows", async () => {
    const list = vi.fn<List>(async () => ({ ok: true, data: [], meta }));
    await expect(
      loadLocalServices(client(list), { destination: "cotijuba" }),
    ).resolves.toEqual({ state: "empty", fetchedAt: meta.generated_at });
  });

  it.each([
    [0, "network"],
    [500, "server"],
    [503, "server"],
    [404, "invalid"],
  ] as const)("maps status %i to the %s error", async (status, reason) => {
    const list = vi.fn<List>(async () => failure(status));
    await expect(
      loadLocalServices(client(list), { destination: "cotijuba" }),
    ).resolves.toEqual({ state: "error", reason });
  });

  it("treats a thrown transport as a network error", async () => {
    const list = vi.fn<List>(async () => {
      throw new TypeError("boom");
    });
    await expect(
      loadLocalServices(client(list), { destination: "cotijuba" }),
    ).resolves.toEqual({ state: "error", reason: "network" });
  });

  it("gives up within 5 s on a read that never answers (deliberate failure)", async () => {
    expect(DEFAULT_TIMEOUT_MS).toBeLessThan(5000);
    vi.useFakeTimers();
    const list = vi.fn<List>(() => new Promise(() => {}));
    const pending = loadLocalServices(client(list), {
      destination: "cotijuba",
    });
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS);
    await expect(pending).resolves.toEqual({
      state: "error",
      reason: "timeout",
    });
  });
});
