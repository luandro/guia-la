// The real Worker entry (apps/api/src/index.ts) inside workerd through
// Miniflare, offline: no account and no network. Bundling, the Miniflare
// start, the local D1 with the repo migrations and the dummy Access bindings
// live here, so the HTTP smoke (workerd-http.run.ts) and the local API server
// (tools/local-api) start the same Worker the same way. Every request goes
// through the Worker's own fetch, so the Hono app, its middleware order, the
// repository and D1 all run as they do in production.
//
// The bundle is built with esbuild (exact pin 0.28.2, already in the lockfile
// through Vite): workerd cannot load TypeScript or extensionless workspace
// imports on its own.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";

import { build } from "esbuild";
import { Log, LogLevel, Miniflare } from "miniflare";
import type { MiniflareOptions } from "miniflare";

import { applyMigrations } from "../../packages/db/src/migrate.ts";

/** A fake team with the real Access domain shape. Never contacted. */
export const ACCESS_ISSUER = "https://guia-la-smoke.cloudflareaccess.com";
/** A fake audience tag: 64 characters of [A-Za-z0-9], the real tag's shape. */
export const ACCESS_AUD = "smokeaudience" + "0".repeat(51);

/** The D1 binding as Miniflare types it (prepare, bind, first, all, batch). */
export type LocalD1 = Awaited<ReturnType<Miniflare["getD1Database"]>>;

export interface LocalWorkerOptions {
  /**
   * Directory for the isolate's D1 state. A fresh temp directory, named
   * `<tmpPrefix>` and a random suffix, when omitted.
   */
  stateDir?: string;
  /** Prefix of the temp directory this start creates (default "local-worker-"). */
  tmpPrefix?: string;
  /**
   * Listen for real HTTP here: the address the CLI prints and a browser
   * reaches. Unset leaves Miniflare's defaults (loopback, a free port).
   */
  host?: string;
  port?: number;
  /**
   * Where the URLs of refused outbound fetches are recorded. The isolate
   * never reaches the network either way; the HTTP smoke asserts on the log.
   */
  outbound?: string[];
  /**
   * Send Miniflare's log and the runtime's own output to stderr, so stdout
   * carries only what the caller prints (the local API's ready line).
   */
  logToStderr?: boolean;
  /**
   * The caller stops the isolate itself on SIGTERM and SIGINT (the local API
   * command). Miniflare installs an exit hook that answers a signal by
   * killing the runtime and exiting 143 at once, before any stop can run;
   * with this on, the hook's signal listeners are set aside as soon as they
   * appear. Its exit listener stays, so an abnormal exit still stops the
   * runtime.
   */
  gracefulSignals?: boolean;
}

const SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT"];

/** Every listener of the stop signals, with its signal. */
const signalListeners = () =>
  SIGNALS.flatMap((signal) =>
    process.listeners(signal).map((listener) => ({ signal, listener })),
  );

export interface LocalWorker {
  /** The running isolate: dispatchFetch, getD1Database, ready. */
  readonly miniflare: Miniflare;
  /** The D1 binding with every repo migration applied. */
  readonly d1: LocalD1;
  /** The address the isolate listens on. */
  readonly url: URL;
  /**
   * Stop the isolate, then remove the state directory this start created: the
   * removal runs even when dispose throws. A caller's own stateDir stays.
   * Safe to call more than once.
   */
  dispose(): Promise<void>;
}

const root = join(import.meta.dirname, "../..");

/** The real Worker entry, bundled as one ES module for workerd. */
async function bundle(): Promise<string> {
  const result = await build({
    entryPoints: [join(root, "apps/api/src/index.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    // Workspace packages declare main, not exports: neutral ignores main
    // unless it is named.
    mainFields: ["module", "main"],
    conditions: ["workerd", "worker"],
    target: "es2022",
    logLevel: "silent",
  });
  const [file] = result.outputFiles ?? [];
  assert.ok(file, "esbuild produced no bundle");
  return file.text;
}

/** Miniflare's log, kept off stdout: every level goes to stderr instead. */
class StderrLog extends Log {
  protected override log(message: string): void {
    process.stderr.write(message + "\n");
  }
}

/**
 * Bundle the Worker entry, start it in Miniflare and apply the repo
 * migrations to a local D1. Access bindings are dummy values with the real
 * shapes, and outbound fetch from the isolate is recorded and refused: a
 * keyset fetch fails closed instead of hanging, and nothing reaches the
 * network. The caller seeds `d1` afterwards.
 */
export async function startLocalWorker(
  options: LocalWorkerOptions = {},
): Promise<LocalWorker> {
  // The bundle first: it can fail before anything exists that needs cleanup.
  const script = await bundle();
  const created = options.stateDir === undefined;
  const stateDir =
    options.stateDir ??
    (await mkdtemp(join(tmpdir(), options.tmpPrefix ?? "local-worker-")));
  try {
    const outbound = options.outbound ?? [];
    const miniflareOptions: MiniflareOptions = {
      modules: true,
      script,
      compatibilityDate: "2026-07-01",
      // Never fetch Cloudflare's cf.json to fill request.cf (parity.run.ts
      // does the same); this must work with the network denied.
      cf: false,
      d1Databases: { DB: "workerd-http" },
      d1Persist: join(stateDir, "d1"),
      bindings: {
        ACCESS_TEAM_DOMAIN: ACCESS_ISSUER,
        ACCESS_AUD: ACCESS_AUD,
      },
      outboundService: (request: { url: string }) => {
        outbound.push(request.url);
        // Miniflare types this handler with its bundled undici Response; at
        // run time it is an ordinary Response, and a refusal is all this needs.
        return new Response("offline", { status: 503 }) as never;
      },
      host: options.host,
      port: options.port,
    };
    if (options.logToStderr === true) {
      miniflareOptions.log = new StderrLog(LogLevel.WARN);
      // The runtime's own streams follow the log: a Worker console.log must
      // never land on the caller's stdout.
      miniflareOptions.handleRuntimeStdio = (
        stdout: Readable,
        stderr: Readable,
      ) => {
        stdout.pipe(process.stderr);
        stderr.pipe(process.stderr);
      };
    }

    // The constructor registers the exit hook's signal listeners; a caller
    // that stops the isolate itself must not lose the race with them.
    const graceful = options.gracefulSignals === true;
    const kept = graceful ? signalListeners() : [];
    const miniflare = new Miniflare(miniflareOptions);
    if (graceful) {
      for (const { signal, listener } of signalListeners()) {
        if (!kept.some((k) => k.signal === signal && k.listener === listener)) {
          process.removeListener(signal, listener);
        }
      }
    }
    let d1: LocalD1;
    let url: URL;
    try {
      d1 = await miniflare.getD1Database("DB");
      await applyMigrations(
        d1 as unknown as Parameters<typeof applyMigrations>[0],
      );
      url = await miniflare.ready;
    } catch (error) {
      await miniflare.dispose().catch(() => {});
      throw error;
    }

    let disposed: Promise<void> | undefined;
    const dispose = (): Promise<void> => {
      disposed ??= (async () => {
        try {
          await miniflare.dispose();
        } finally {
          if (created) await rm(stateDir, { recursive: true, force: true });
        }
      })();
      return disposed;
    };
    return { miniflare, d1, url, dispose };
  } catch (error) {
    if (created) await rm(stateDir, { recursive: true, force: true });
    throw error;
  }
}
