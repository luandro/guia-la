/**
 * Verification keys for Cloudflare Access tokens (07-5).
 *
 * - `createJwksKeySource`: the team's certs endpoint, with a bounded fetch and
 *   a module-level cache per certs URL.
 * - `staticKeySource`: a JWKS held in memory (tests, no network).
 *
 * A key is kept only when it can verify an Access token: RSA, alg RS256 or
 * absent, use sig or absent, a modulus of at least 2048 bits. Everything else
 * in the document is ignored.
 *
 * Keys come from the team's origin and nowhere else: the fetch never follows
 * a redirect. A refresh is single-flight per certs URL, and no caller waits
 * for one, and no invocation is kept alive for one, longer than the fetch
 * timeout and a second.
 */
import { decodeBase64Url } from "./base64url";

/**
 * The Worker's waitUntil: it keeps the invocation alive until the promise
 * settles, after the response is sent. A refresh is handed to it so that the
 * fetch outlives the request that started it.
 */
export type WaitUntil = (promise: Promise<void>) => void;

/**
 * Where verification keys come from. Null for a kid the keyset does not hold.
 * The lookup that starts a fetch hands it to `waitUntil`, when it has one,
 * under the fetch's deadline. A lookup that joins a fetch already in flight
 * hands over nothing.
 */
export interface KeySource {
  getKey(kid: string, waitUntil?: WaitUntil): Promise<CryptoKey | null>;
}

/** No verification key is available at all. The caller answers 401. */
export class KeysUnavailable extends Error {
  constructor() {
    super("no verification keys available");
    this.name = "KeysUnavailable";
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface JwksOptions {
  certsUrl: string;
  /** The transport. Defaults to the global fetch, read when a fetch is made. */
  fetch?: FetchLike;
  /** The clock, in epoch milliseconds. */
  now: () => number;
  /**
   * Where a refresh deadline is armed, for a waiting caller and for the
   * promise handed to `waitUntil`. Defaults to the global timers.
   */
  timers?: JwksTimers;
  /** A fetched keyset is fresh for this long. Default 5 minutes. */
  ttlMs?: number;
  /** At most one fetch per window, whatever asks for it. Default 30 seconds. */
  cooldownMs?: number;
}

/** The two timer functions a deadline needs, as every runtime spells them. */
export interface JwksTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const MAX_BODY_BYTES = 64 * 1024;
const MAX_KEYS = 20;
const TIMEOUT_MS = 3000;
/**
 * How long a caller waits for a refresh, and an invocation is held for one:
 * the fetch timeout, and a second for its result to be stored. An attempt
 * still in flight past it is abandoned.
 */
const WAIT_MS = TIMEOUT_MS + 1000;
const DEFAULT_TTL_MS = 300_000;
const DEFAULT_COOLDOWN_MS = 30_000;
/** Past its TTL, a keyset outlives failed refetches for this long, no more. */
const STALE_GRACE_MS = 3_600_000;

/** The global fetch, looked up per call so a replacement is honoured. */
const globalFetch: FetchLike = (input, init) => globalThis.fetch(input, init);

/** The global timers, looked up per call the same way. */
const globalTimers: JwksTimers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

type KeySet = Map<string, CryptoKey>;

/** One refresh attempt: the fetch every waiting caller shares, and when it began. */
interface Attempt {
  /** Settles when the attempt is over, however it went. */
  promise: Promise<void>;
  /** When it started, in epoch milliseconds. */
  startedAt: number;
}

interface Entry {
  /** The last good keyset that arrived: at least one key. */
  keyset: KeySet | null;
  /** When that keyset arrived, in epoch milliseconds. */
  fetchedAt: number;
  /** When the last fetch attempt started, whatever its outcome. */
  lastAttempt: number;
  /** The attempt in flight, shared by every caller that needs its result. */
  inflight: Attempt | null;
}

/**
 * Keysets by certs URL. Module level on purpose: the Worker entry builds the
 * app (and with it a key source) once per request, and isolates are reused.
 */
const cache = new Map<string, Entry>();

/** Test-only: forgets every cached keyset. */
export function resetJwksCache(): void {
  cache.clear();
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The bit length of an unsigned big-endian integer. */
function modulusBits(bytes: Uint8Array): number {
  let first = 0;
  while (first < bytes.length && bytes[first] === 0) first++;
  if (first === bytes.length) return 0;
  return (bytes.length - first - 1) * 8 + (32 - Math.clz32(bytes[first]!));
}

/** What this library needs of a kept key. */
interface RsaJwk {
  readonly kty: "RSA";
  readonly n: string;
  readonly e: string;
}

/**
 * The key under its kid when it can verify an Access token, else null. Only
 * the modulus and exponent go to WebCrypto: key_ops and ext are not consulted.
 */
function usable(jwk: unknown): { kid: string; jwk: RsaJwk } | null {
  if (!isObject(jwk) || jwk.kty !== "RSA") return null;
  if (jwk.alg !== undefined && jwk.alg !== "RS256") return null;
  if (jwk.use !== undefined && jwk.use !== "sig") return null;
  const { kid, n, e } = jwk;
  if (typeof kid !== "string" || kid === "") return null;
  if (typeof n !== "string" || typeof e !== "string") return null;
  const modulus = decodeBase64Url(n);
  if (modulus === null || modulusBits(modulus) < 2048) return null;
  return { kid, jwk: { kty: "RSA", n, e } };
}

async function importVerifyKey(jwk: RsaJwk): Promise<CryptoKey | null> {
  try {
    return await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
  } catch {
    return null;
  }
}

/**
 * The usable keys of a JWKS document, by kid. The first key of a duplicated
 * kid wins. Null when nothing in it can verify a token.
 */
async function importKeySet(document: unknown): Promise<KeySet | null> {
  if (
    !isObject(document) ||
    !Array.isArray(document.keys) ||
    document.keys.length > MAX_KEYS
  ) {
    return null;
  }
  const keyset: KeySet = new Map();
  for (const raw of document.keys) {
    const key = usable(raw);
    if (key === null || keyset.has(key.kid)) continue;
    const imported = await importVerifyKey(key.jwk);
    if (imported !== null) keyset.set(key.kid, imported);
  }
  return keyset.size > 0 ? keyset : null;
}

/** The body as UTF-8 text, or null when it is over the cap or unreadable. */
async function readBounded(
  res: Response,
  maxBytes: number,
): Promise<string | null> {
  const reader = res.body?.getReader();
  if (reader === undefined) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Already refused; how the stream closes is not this call's concern.
        }
        return null;
      }
      chunks.push(value);
    }
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      joined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(joined);
  } catch {
    return null;
  }
}

/** One fetch of the certs endpoint. Rejects whenever the result is unusable. */
async function fetchKeySet(opts: JwksOptions): Promise<KeySet> {
  const res = await (opts.fetch ?? globalFetch)(opts.certsUrl, {
    // Never followed: verification keys come from the team's origin alone.
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // A 3xx is not a 200. So is the opaque redirect a browser-grade transport
  // reports instead (type "opaqueredirect", status 0).
  if (res.status !== 200 || res.type === "opaqueredirect") {
    throw new KeysUnavailable();
  }
  // A transport that followed a redirect anyway answers from the final URL.
  // (A Response built by hand has no URL: nothing is claimed about it.)
  if (res.url !== "" && res.url !== opts.certsUrl) {
    throw new KeysUnavailable();
  }
  const text = await readBounded(res, MAX_BODY_BYTES);
  if (text === null) throw new KeysUnavailable();
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    throw new KeysUnavailable();
  }
  const keyset = await importKeySet(document);
  if (keyset === null) throw new KeysUnavailable();
  return keyset;
}

const entryOf = (certsUrl: string): Entry => {
  let entry = cache.get(certsUrl);
  if (entry === undefined) {
    entry = {
      keyset: null,
      fetchedAt: 0,
      lastAttempt: Number.NEGATIVE_INFINITY,
      inflight: null,
    };
    cache.set(certsUrl, entry);
  }
  return entry;
};

/**
 * The key for `kid` out of what is held. Throws KeysUnavailable when nothing
 * usable was ever fetched, or when the last good keyset is past its grace.
 */
function finish(
  entry: Entry,
  kid: string,
  ttl: number,
  now: () => number,
): CryptoKey | null {
  const { keyset } = entry;
  if (keyset === null || now() - entry.fetchedAt > ttl + STALE_GRACE_MS) {
    throw new KeysUnavailable();
  }
  return keyset.get(kid) ?? null;
}

/**
 * What is left of an attempt's budget at `now`: never less than zero, and
 * never more than the whole, whatever the clock did.
 */
const leftToWait = (attempt: Attempt, now: number): number =>
  Math.max(0, Math.min(WAIT_MS, WAIT_MS - (now - attempt.startedAt)));

/**
 * Resolves once the promise settles or `ms` has passed, whichever comes
 * first. A deadline the promise beats is cleared.
 */
function untilSettledOrDeadline(
  promise: Promise<void>,
  ms: number,
  timers: JwksTimers,
): Promise<void> {
  return new Promise((resolve) => {
    const handle = timers.setTimeout(() => resolve(), ms);
    const settled = () => {
      timers.clearTimeout(handle);
      resolve();
    };
    promise.then(settled, settled);
  });
}

/** The key source behind the team's certs endpoint. */
export function createJwksKeySource(opts: JwksOptions): KeySource {
  const ttl = opts.ttlMs ?? DEFAULT_TTL_MS;
  const cooldown = opts.cooldownMs ?? DEFAULT_COOLDOWN_MS;

  /** Starts one fetch and shares it; records when it started. */
  const startFetch = (entry: Entry): Attempt => {
    const startedAt = opts.now();
    entry.lastAttempt = startedAt;
    const attempt: Attempt = { promise: Promise.resolve(), startedAt };
    // Settles when the attempt is over, however it went, and never rejects: a
    // failure that arrives after the last waiter has left is nobody's to observe.
    attempt.promise = (async () => {
      try {
        const keyset = await fetchKeySet(opts);
        // Only while the entry still waits on this attempt. One evicted as
        // abandoned (see getKey) gives way to a newer fetch and its keys.
        if (entry.inflight === attempt) {
          entry.keyset = keyset;
          entry.fetchedAt = opts.now();
        }
      } catch {
        // The refresh failed: what the entry holds is served, inside its grace.
      } finally {
        if (entry.inflight === attempt) entry.inflight = null;
      }
    })();
    entry.inflight = attempt;
    return attempt;
  };

  return {
    async getKey(kid, waitUntil) {
      const entry = entryOf(opts.certsUrl);
      // A fresh hit is answered at once: no fetch, and no waiting for a
      // refetch some other caller has started.
      if (
        entry.keyset !== null &&
        opts.now() - entry.fetchedAt < ttl &&
        entry.keyset.has(kid)
      ) {
        return entry.keyset.get(kid) ?? null;
      }
      let attempt = entry.inflight;
      // An attempt this old is abandoned. Its fetch carries a 3 s abort signal,
      // so one still in flight is usually a transport that ignores the signal:
      // nothing will settle it.
      const abandoned =
        attempt !== null && opts.now() - attempt.startedAt > WAIT_MS;
      if (abandoned) entry.inflight = attempt = null;
      let started = false;
      if (attempt === null) {
        // At most one fetch per cooldown window, hit or miss. An abandoned
        // attempt never finished, so the window does not wait on it.
        if (!abandoned && opts.now() - entry.lastAttempt < cooldown) {
          return finish(entry, kid, ttl, opts.now);
        }
        attempt = startFetch(entry);
        started = true;
      }
      // Nobody waits past the attempt's deadline, wherever they joined it.
      const settled = untilSettledOrDeadline(
        attempt.promise,
        leftToWait(attempt, opts.now()),
        opts.timers ?? globalTimers,
      );
      // The fetch outlives the request that started it when the runtime is
      // told to keep it. That request alone hands it over, and under the
      // deadline above: a request that joined the refresh keeps no invocation
      // alive, and one that never settles holds its starter's invocation for
      // no longer than the budget.
      if (started) waitUntil?.(settled);
      await settled;
      // Settled or timed out, what the entry holds is the answer: the key, a
      // stale one inside the grace, or (from finish) no key at all.
      return finish(entry, kid, ttl, opts.now);
    },
  };
}

/** A key source over a JWKS already in memory. The keys are imported once, on first use. */
export function staticKeySource(jwks: unknown): KeySource {
  let ready: Promise<KeySet> | null = null;
  return {
    getKey(kid) {
      ready ??= importKeySet(jwks).then((keyset) => {
        if (keyset === null) throw new KeysUnavailable();
        return keyset;
      });
      return ready.then((keyset) => keyset.get(kid) ?? null);
    },
  };
}
