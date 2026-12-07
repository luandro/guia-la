import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  KeysUnavailable,
  createJwksKeySource,
  resetJwksCache,
  staticKeySource,
} from "../../src/auth/jwks";
import type { FetchLike, KeySource } from "../../src/auth/jwks";
import {
  CERTS_URL,
  ISSUER,
  NOW_MS,
  accessKeys,
  ecJwk,
  rsaKey,
} from "./keys.test-helper";
import type { KeyRing } from "./keys.test-helper";
import { WAIT, deadlines, hangs, reported } from "./timers.test-helper";
import type { HandTimers } from "./timers.test-helper";

const TTL = 300_000;
const COOLDOWN = 30_000;
/** One hour past the TTL: how long a keyset outlives failed refetches. */
const GRACE = 3_600_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

interface Call {
  url: string;
  init: RequestInit | undefined;
}
type Reply = () => Response | Promise<Response>;
/** Extra options every source of a fixture is built with: the hand-fired timers. */
type Extra = Partial<HandTimers>;

/** A certs endpoint double: a fetch spy, a hand-set clock and a switchable reply. */
interface Fixture {
  calls: Call[];
  make(ttlMs?: number, cooldownMs?: number): KeySource;
  advance(ms: number): void;
  reply(next: Reply): void;
}

function fixture(first: Reply, extra: Extra = {}): Fixture {
  let clock = NOW_MS;
  let respond = first;
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond();
  };
  const now = () => clock;
  return {
    calls,
    make: (ttlMs, cooldownMs) =>
      createJwksKeySource({
        certsUrl: CERTS_URL,
        fetch,
        now,
        ...extra,
        ttlMs,
        cooldownMs,
      }),
    advance: (ms) => {
      clock += ms;
    },
    reply: (next) => {
      respond = next;
    },
  };
}

const isKey = (key: CryptoKey | null) => key instanceof CryptoKey;

let ring: KeyRing;
beforeEach(async () => {
  resetJwksCache();
  ring = await accessKeys();
});
afterEach(() => {
  resetJwksCache();
});

describe("createJwksKeySource", () => {
  it("fetches the certs URL once, with an abort signal, then serves from cache", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    const key = await source.getKey("key-1");
    expect(isKey(key)).toBe(true);
    expect(key?.type).toBe("public");
    expect(key?.usages).toEqual(["verify"]);
    expect(key?.extractable).toBe(false);
    expect(await source.getKey("key-1")).toBe(key);
    expect(isKey(await source.getKey("key-2"))).toBe(true);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.url).toBe(CERTS_URL);
    const signal = f.calls[0]?.init?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
  });

  it("a cache hit does not refetch, from any source of the same URL", async () => {
    const f = fixture(() => json(ring.jwks()));
    const key = await f.make(TTL, COOLDOWN).getKey("key-1");
    expect(await f.make(TTL, COOLDOWN).getKey("key-1")).toBe(key);
    expect(await f.make().getKey("key-1")).toBe(key);
    expect(f.calls).toHaveLength(1);
  });

  it("caches per certs URL", async () => {
    const f = fixture(() => json(ring.jwks()));
    const other = ISSUER + "/other-certs";
    const fetch: FetchLike = async (url) => {
      f.calls.push({ url, init: undefined });
      return json(ring.jwks());
    };
    const now = () => NOW_MS;
    await createJwksKeySource({ certsUrl: CERTS_URL, fetch, now }).getKey("k");
    await createJwksKeySource({ certsUrl: other, fetch, now }).getKey("k");
    await createJwksKeySource({ certsUrl: CERTS_URL, fetch, now }).getKey("k");
    expect(f.calls.map((c) => c.url)).toEqual([CERTS_URL, other]);
  });

  it("an unknown kid refetches once, then answers unknown for a cooldown", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    await source.getKey("key-1");
    f.advance(COOLDOWN);
    expect(await source.getKey("key-3")).toBeNull();
    expect(f.calls).toHaveLength(2);
    expect(await source.getKey("key-3")).toBeNull();
    expect(await source.getKey("key-4")).toBeNull();
    expect(isKey(await source.getKey("key-1"))).toBe(true);
    expect(f.calls).toHaveLength(2);
    f.advance(COOLDOWN);
    expect(await source.getKey("key-3")).toBeNull();
    expect(f.calls).toHaveLength(3);
  });

  it("a refetch picks up a rotated key", async () => {
    const rotated = await rsaKey("key-3");
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    expect(await source.getKey("key-3"), "not in the document yet").toBeNull();
    expect(f.calls).toHaveLength(1);
    f.advance(COOLDOWN);
    f.reply(() => json({ keys: [...ring.jwks().keys, rotated.jwk] }));
    expect(isKey(await source.getKey("key-3"))).toBe(true);
    expect(f.calls).toHaveLength(2);
  });

  it("a key rotated out of the document is unknown after the next refetch", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    await source.getKey("key-1");
    f.advance(TTL + 1);
    f.reply(() => json(ring.jwks([ring.keys[1]!])));
    expect(await source.getKey("key-1")).toBeNull();
    expect(f.calls).toHaveLength(2);
  });

  it("refreshes a stale keyset, and only once per cooldown", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    await source.getKey("key-1");
    f.advance(TTL - 1);
    await source.getKey("key-1");
    expect(f.calls, "still fresh").toHaveLength(1);
    f.advance(2);
    await source.getKey("key-1");
    expect(f.calls, "past the TTL").toHaveLength(2);
    f.advance(1000);
    await source.getKey("key-1");
    expect(f.calls, "fresh again").toHaveLength(2);
  });

  it("uses a 30 second cooldown by default", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make();
    await source.getKey("key-1");
    f.advance(COOLDOWN - 1);
    await source.getKey("nope");
    expect(f.calls, "inside the cooldown").toHaveLength(1);
    f.advance(1);
    await source.getKey("nope");
    expect(f.calls, "past the cooldown").toHaveLength(2);
  });

  it("uses a 5 minute TTL by default", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make();
    await source.getKey("key-1");
    f.advance(TTL - 1);
    await source.getKey("key-1");
    expect(f.calls, "inside the TTL").toHaveLength(1);
    f.advance(1);
    await source.getKey("key-1");
    expect(f.calls, "past the TTL").toHaveLength(2);
    // The refetch renewed the keyset: the TTL starts again from it.
    f.advance(TTL - 1);
    await source.getKey("key-1");
    expect(f.calls, "fresh again").toHaveLength(2);
  });

  it("concurrent lookups on a cold cache share one fetch", async () => {
    const f = fixture(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return json(ring.jwks());
    });
    const source = f.make(TTL, COOLDOWN);
    const keys = await Promise.all(
      Array.from({ length: 8 }, () => source.getKey("key-1")),
    );
    expect(keys.every(isKey)).toBe(true);
    expect(new Set(keys).size).toBe(1);
    expect(f.calls).toHaveLength(1);
  });

  it("concurrent unknown-kid lookups dedupe to one refetch", async () => {
    const f = fixture(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return json(ring.jwks());
    });
    const source = f.make(TTL, COOLDOWN);
    await source.getKey("key-1");
    f.advance(COOLDOWN);
    const keys = await Promise.all(
      Array.from({ length: 8 }, () => source.getKey("key-3")),
    );
    expect(keys).toEqual(Array.from({ length: 8 }, () => null));
    expect(f.calls).toHaveLength(2);
  });

  it("a cache hit does not wait for a refetch another caller started", async () => {
    let released = false;
    let release = () => {};
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    await source.getKey("key-1");
    f.advance(COOLDOWN);
    f.reply(
      () =>
        new Promise<Response>((resolve) => {
          release = () => {
            released = true;
            resolve(json(ring.jwks()));
          };
        }),
    );
    const pending = source.getKey("key-3");
    const hit = await source.getKey("key-1");
    expect(isKey(hit)).toBe(true);
    expect(released, "the refetch is still in flight").toBe(false);
    expect(f.calls).toHaveLength(2);
    release();
    expect(await pending).toBeNull();
  });

  it.each([
    ["a rejected fetch", () => Promise.reject(new TypeError("fetch failed"))],
    ["a non-200 status", () => json({ keys: [] }, 503)],
    ["a redirect", () => new Response(null, { status: 302 })],
    [
      "an oversize body",
      () =>
        new Response(JSON.stringify(ring.jwks()).padEnd(64 * 1024 + 1, " ")),
    ],
    ["bad JSON", () => new Response("<html>")],
    ["JSON that is not an object", () => new Response("[]")],
    ["no keys member", () => new Response("{}")],
    ["a keys member that is not an array", () => new Response('{"keys":{}}')],
    [
      "more than 20 keys",
      () =>
        json({
          keys: Array.from({ length: 21 }, (_unused, i) => ({
            ...ring.keys[0]!.jwk,
            kid: "k" + i,
          })),
        }),
    ],
    ["an empty key set", () => json({ keys: [] })],
    [
      "only unusable keys",
      async () =>
        json({
          keys: [await ecJwk("ec"), (await rsaKey("small", 1024)).jwk],
        }),
    ],
    [
      "a body that is not JSON text",
      () => new Response(new Uint8Array([0xff])),
    ],
    ["an empty body", () => new Response(null)],
  ])("is unavailable when there is no cache: %s", async (_name, reply) => {
    const f = fixture(reply);
    await expect(f.make(TTL, COOLDOWN).getKey("key-1")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
    expect(f.calls).toHaveLength(1);
  });

  it("accepts a body of exactly 64 KiB holding exactly 20 keys", async () => {
    const text = JSON.stringify({
      keys: Array.from({ length: 20 }, (_unused, i) => ({
        ...ring.keys[0]!.jwk,
        kid: "k" + i,
      })),
    }).padEnd(64 * 1024, " ");
    expect(new TextEncoder().encode(text)).toHaveLength(64 * 1024);
    const f = fixture(() => new Response(text));
    expect(isKey(await f.make(TTL, COOLDOWN).getKey("k19"))).toBe(true);
  });

  it("does not retry a failed fetch inside the cooldown, then recovers", async () => {
    const f = fixture(() => Promise.reject(new TypeError("fetch failed")));
    const source = f.make(TTL, COOLDOWN);
    await expect(source.getKey("key-1")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
    await expect(source.getKey("key-1")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
    expect(f.calls).toHaveLength(1);
    f.advance(COOLDOWN);
    await expect(source.getKey("key-1")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
    expect(f.calls).toHaveLength(2);
    f.reply(() => json(ring.jwks()));
    f.advance(COOLDOWN);
    expect(isKey(await source.getKey("key-1"))).toBe(true);
    expect(f.calls).toHaveLength(3);
  });

  it("serves the last good keyset for an hour past its TTL while refetches fail", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    const key = await source.getKey("key-1");
    f.advance(TTL + 1);
    f.reply(() => Promise.reject(new TypeError("fetch failed")));
    expect(await source.getKey("key-1"), "just past the TTL").toBe(key);
    expect(f.calls).toHaveLength(2);
    // Inside the hour every request is served, and the failed refetches come
    // at most once per cooldown (at +30 s of this loop).
    for (let second = 1; second <= 45; second++) {
      f.advance(1000);
      expect(await source.getKey("key-1"), `${second}s in`).toBe(key);
    }
    expect(f.calls).toHaveLength(3);
    // An unknown kid stays unknown: staleness never widens the keyset.
    expect(await source.getKey("key-3")).toBeNull();
    // The last instant inside the hour still serves...
    f.advance(TTL + GRACE - (TTL + 1) - 45_000);
    expect(await source.getKey("key-1"), "last ms of the hour").toBe(key);
    // ...and the first one past it does not.
    f.advance(2);
    await expect(
      source.getKey("key-1"),
      "past the hour",
    ).rejects.toBeInstanceOf(KeysUnavailable);
  });

  it("stops serving a stale keyset once a refetch succeeds", async () => {
    const f = fixture(() => json(ring.jwks()));
    const source = f.make(TTL, COOLDOWN);
    const key = await source.getKey("key-1");
    f.advance(TTL + 1);
    f.reply(() => json(ring.jwks([ring.keys[1]!])));
    expect(await source.getKey("key-1")).toBeNull();
    expect(await source.getKey("key-2")).not.toBe(key);
    expect(f.calls).toHaveLength(2);
  });

  it("resetJwksCache forgets the keyset", async () => {
    const f = fixture(() => json(ring.jwks()));
    await f.make(TTL, COOLDOWN).getKey("key-1");
    resetJwksCache();
    expect(isKey(await f.make(TTL, COOLDOWN).getKey("key-1"))).toBe(true);
    expect(f.calls).toHaveLength(2);
  });
});

/** The certs endpoint of another team: where a redirect must never lead. */
const ELSEWHERE =
  "https://other-team.cloudflareaccess.com/cdn-cgi/access/certs";

type WaitUntil = (promise: Promise<void>) => void;

/** One lookup as the middleware makes it: the kid, and the Worker's waitUntil. */
const lookup = (source: KeySource, kid: string, waitUntil?: WaitUntil) =>
  (
    source.getKey as (
      kid: string,
      waitUntil?: WaitUntil,
    ) => Promise<CryptoKey | null>
  )(kid, waitUntil);

describe("where a refresh takes its keys from", () => {
  it.each([
    [
      "a 302 to another origin",
      () =>
        new Response(null, {
          status: 302,
          headers: { location: ELSEWHERE },
        }),
    ],
    [
      "an opaque redirect",
      () => reported(new Response(null), { status: 0, type: "opaqueredirect" }),
    ],
    [
      "a 200 from another origin, as a followed redirect leaves it",
      () =>
        reported(new Response(JSON.stringify(ring.jwks())), {
          url: ELSEWHERE,
          redirected: true,
        }),
    ],
    [
      "a 200 from another URL, as the real fetch reports one",
      async () =>
        fetch(
          "data:application/json;base64," + btoa(JSON.stringify(ring.jwks())),
        ),
    ],
  ])("takes no key from %s", async (_name, reply) => {
    const f = fixture(() => reply());
    const source = f.make(TTL, COOLDOWN);
    await expect(source.getKey("key-1")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
    const init = f.calls[0]?.init;
    expect(init?.redirect, "a redirect is never followed").toBe("manual");
    expect(init?.signal, "the fetch is still bounded").toBeInstanceOf(
      AbortSignal,
    );
    // Nothing reached the cache: from any source of this URL there is no key...
    await expect(f.make(TTL, COOLDOWN).getKey("key-1")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
    await expect(source.getKey("key-2")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
    expect(f.calls, "still inside the cooldown").toHaveLength(1);
    // ...and the endpoint is asked again once the cooldown ends.
    f.advance(COOLDOWN);
    f.reply(() => json(ring.jwks()));
    expect(isKey(await source.getKey("key-1"))).toBe(true);
    expect(f.calls).toHaveLength(2);
  });
});

describe("a refresh that does not settle", () => {
  it("fails its waiters over at the deadline, and a later lookup starts afresh", async () => {
    const d = deadlines();
    const f = fixture(hangs, d);
    const source = f.make(TTL, COOLDOWN);
    const owner = source.getKey("key-1");
    const joiner = source.getKey("key-2");
    // One fetch for both, and each waits for the whole budget, no longer.
    expect(f.calls).toHaveLength(1);
    expect(d.asked).toEqual([WAIT, WAIT]);
    expect(d.armed, "nothing settled: both deadlines are armed").toBe(2);
    d.fire();
    await expect(owner).rejects.toBeInstanceOf(KeysUnavailable);
    await expect(joiner).rejects.toBeInstanceOf(KeysUnavailable);
    // At exactly the limit the attempt is not abandoned: it is still shared,
    // and the budget that is left is nothing.
    f.advance(WAIT);
    const last = source.getKey("key-1");
    expect(d.asked.at(-1)).toBe(0);
    expect(f.calls).toHaveLength(1);
    d.fire();
    await expect(last).rejects.toBeInstanceOf(KeysUnavailable);
    // Past it the attempt is evicted and a new fetch starts, even inside the
    // cooldown the abandoned attempt began.
    f.advance(1);
    f.reply(() => json(ring.jwks()));
    expect(isKey(await source.getKey("key-1"))).toBe(true);
    expect(f.calls).toHaveLength(2);
  }, 1000);

  it("serves the stale keyset, up to the end of its hour", async () => {
    const d = deadlines();
    const f = fixture(() => json(ring.jwks()), d);
    const source = f.make(TTL, COOLDOWN);
    const key = await source.getKey("key-1");
    expect(d.armed, "the first fetch settled: its deadline is cleared").toBe(0);
    f.advance(TTL + 1);
    f.reply(hangs);
    const pending = source.getKey("key-1");
    expect(d.asked).toEqual([WAIT, WAIT]);
    d.fire();
    expect(await pending, "past the deadline").toBe(key);
    // The last instant inside the hour is still served...
    f.advance(TTL + GRACE - (TTL + 1));
    const last = source.getKey("key-1");
    d.fire();
    expect(await last, "last ms of the hour").toBe(key);
    // ...and the first one past it is not.
    f.advance(2);
    const past = source.getKey("key-1");
    d.fire();
    await expect(past, "past the hour").rejects.toBeInstanceOf(KeysUnavailable);
  }, 1000);

  it("brings nothing back once evicted: a late result does not replace a newer fetch's keys", async () => {
    const rotated = await rsaKey("key-3");
    const d = deadlines();
    let land = () => {};
    const f = fixture(
      () =>
        new Promise<Response>((resolve) => {
          land = () => resolve(json({ keys: [rotated.jwk] }));
        }),
      d,
    );
    const source = f.make(TTL, COOLDOWN);
    const abandoned = source.getKey("key-1");
    expect(d.asked).toEqual([WAIT]);
    d.fire();
    await expect(abandoned).rejects.toBeInstanceOf(KeysUnavailable);
    // Past the limit the next lookup evicts the attempt and fetches anew.
    f.advance(WAIT + 1);
    f.reply(() => json(ring.jwks()));
    const key = await source.getKey("key-1");
    expect(isKey(key)).toBe(true);
    expect(f.calls).toHaveLength(2);
    // The abandoned fetch answers now, with another keyset altogether.
    land();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(await source.getKey("key-1"), "the newer fetch's keys stand").toBe(
      key,
    );
    expect(await source.getKey("key-3")).toBeNull();
    expect(f.calls).toHaveLength(2);
  }, 1000);

  it("hands the refresh to the waitUntil of the caller that started it: the fetch itself, once", async () => {
    let release = () => {};
    const f = fixture(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(json(ring.jwks()));
        }),
    );
    const source = f.make(TTL, COOLDOWN);
    const kept: Promise<void>[] = [];
    const waitUntil: WaitUntil = (promise) => {
      kept.push(promise);
    };
    const owner = lookup(source, "key-1", waitUntil);
    // A lookup for an unknown kid joins the same refresh and hands over
    // nothing: it keeps no invocation alive.
    const joiner = lookup(source, "key-3", waitUntil);
    expect(kept).toHaveLength(1);
    // What was handed over is the refresh: it settles when the fetch does.
    let settled = false;
    void kept[0]!.then(() => {
      settled = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(settled, "the fetch is still in flight").toBe(false);
    release();
    expect(isKey(await owner)).toBe(true);
    expect(await joiner).toBeNull();
    expect(settled).toBe(true);
    // A fresh cache hit starts no refresh, so there is nothing to hand over.
    await lookup(source, "key-1", waitUntil);
    expect(kept).toHaveLength(1);
  });

  it("a burst on a hung refresh: only its starter hands the refresh to waitUntil, and only until the deadline", async () => {
    const burst = 6;
    const d = deadlines();
    const f = fixture(() => json(ring.jwks()), d);
    const source = f.make(TTL, COOLDOWN);
    await source.getKey("key-1");
    f.advance(COOLDOWN);
    f.reply(hangs);
    // Every request brings its own waitUntil, as every invocation has its own.
    const handovers: Promise<void>[][] = Array.from(
      { length: burst },
      () => [],
    );
    const lookups = handovers.map((kept, index) =>
      lookup(source, `key-${index + 3}`, (promise) => {
        kept.push(promise);
      }),
    );
    // One refresh for the whole burst. Every deadline, the handed-over one
    // included, asks for the whole budget: nothing is held past it.
    expect(f.calls).toHaveLength(2);
    expect(d.asked.every((ms) => ms === WAIT)).toBe(true);
    const held = handovers[0]?.[0];
    expect(held).toBeInstanceOf(Promise);
    // The fetch never answers. Until the deadline what was handed over is
    // pending: the starter's invocation is held...
    let released = false;
    void held!.then(() => {
      released = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(released, "the deadline is not reached").toBe(false);
    // ...and at the deadline it settles by itself: that invocation is let go
    // while the fetch hangs on.
    d.fire();
    expect(await Promise.all(lookups)).toEqual(
      Array.from({ length: burst }, () => null),
    );
    expect(released, "let go at the deadline").toBe(true);
    // The requests that joined the refresh handed over nothing, ever.
    expect(handovers.map((kept) => kept.length)).toEqual([1, 0, 0, 0, 0, 0]);
  }, 1000);
});

describe("staticKeySource", () => {
  it("holds the document's keys and nothing else", async () => {
    const source = staticKeySource(ring.jwks());
    expect(isKey(await source.getKey("key-1"))).toBe(true);
    expect(isKey(await source.getKey("key-2"))).toBe(true);
    expect(await source.getKey("key-3")).toBeNull();
    expect(await source.getKey("")).toBeNull();
  });

  it("returns keys that verify their own signatures and no other", async () => {
    const source = staticKeySource(ring.jwks());
    const data = new Uint8Array([1, 2, 3]);
    for (const [index, key] of ring.keys.entries()) {
      const imported = await source.getKey(key.kid);
      expect(isKey(imported), key.kid).toBe(true);
      expect(
        await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5",
          imported!,
          await key.sign(data),
          data,
        ),
      ).toBe(true);
      expect(
        await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5",
          imported!,
          await ring.keys[1 - index]!.sign(data),
          data,
        ),
      ).toBe(false);
    }
  });

  it("ignores every key that cannot verify an Access token", async () => {
    const good = ring.keys[0]!.jwk;
    const ignored = [
      "ec",
      "small",
      "rs512",
      "enc",
      "algnull",
      "usenull",
      "pad",
      "short",
      "spaced",
    ];
    const source = staticKeySource({
      keys: [
        await ecJwk("ec"),
        (await rsaKey("small", 1024)).jwk,
        { ...good, kid: "rs512", alg: "RS512" },
        { ...good, kid: "enc", use: "enc" },
        { ...good, kid: "algnull", alg: null },
        { ...good, kid: "usenull", use: null },
        { ...good, kid: "pad", n: (good.n as string) + "=" },
        { ...good, kid: "short", n: "AAAA" },
        { ...good, kid: "spaced", n: " " + good.n },
        { ...good, kid: "noexponent", e: undefined },
        { kty: "RSA", n: good.n, e: good.e },
        { ...good, kid: "" },
        "not a key",
        null,
        // What a JWK export also carries: harmless, and still kept.
        { ...good, kid: "exported", key_ops: ["verify"], ext: true },
        ring.keys[1]!.jwk,
      ],
    });
    for (const kid of [...ignored, "noexponent"]) {
      expect(await source.getKey(kid), kid).toBeNull();
    }
    expect(isKey(await source.getKey("exported"))).toBe(true);
    expect(isKey(await source.getKey("key-2"))).toBe(true);
  });

  it("keeps a 2048-bit modulus and ignores a 2047-bit one", async () => {
    const good = ring.keys[0]!.jwk;
    const n = Buffer.from(good.n as string, "base64url");
    expect(n).toHaveLength(256);
    expect(n[0]! & 0x80).toBe(0x80);
    n[0] = n[0]! & 0x7f;
    const source = staticKeySource({
      keys: [
        { ...good, kid: "full" },
        { ...good, kid: "short", n: n.toString("base64url") },
      ],
    });
    expect(await source.getKey("short")).toBeNull();
    expect(isKey(await source.getKey("full"))).toBe(true);
  });

  it("keeps the first key of a duplicated kid", async () => {
    const [first, second] = ring.keys;
    const source = staticKeySource({
      keys: [{ ...first!.jwk }, { ...second!.jwk, kid: first!.kid }],
    });
    const key = await source.getKey(first!.kid);
    expect(isKey(key)).toBe(true);
    const data = new Uint8Array([1]);
    expect(
      await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key!,
        await first!.sign(data),
        data,
      ),
    ).toBe(true);
    expect(
      await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key!,
        await second!.sign(data),
        data,
      ),
    ).toBe(false);
  });

  it.each([
    ["an empty key set", { keys: [] }],
    ["no keys member", {}],
    ["an EC key only", null],
    ["a 1024-bit key only", null],
    ["null", null],
    ["a string", "keys"],
    ["an array", []],
  ])("is unavailable for %s", async (name, jwks) => {
    const document =
      name === "an EC key only"
        ? { keys: [await ecJwk("ec")] }
        : name === "a 1024-bit key only"
          ? { keys: [(await rsaKey("small", 1024)).jwk] }
          : jwks;
    await expect(staticKeySource(document).getKey("ec")).rejects.toBeInstanceOf(
      KeysUnavailable,
    );
  });
});
