#!/usr/bin/env node
// The local API server: the real API Worker (apps/api/src/index.ts) inside
// workerd, seeded with labelled synthetic rows whose dates are computed at
// start, so boats and tides are valid today in America/Belem (spec 8: proof
// runs use the real API Worker in workerd with a seeded local D1, never a
// mocked response).
//
//   node --import ./tools/d1-parity/ts-resolve.mjs tools/local-api/local-api.ts \
//     [--host <host>] [--port <port>] [--no-tides]
//
// --host defaults to 127.0.0.1 and --port to 8787 (0 picks a free port).
// --no-tides seeds no tide series, the state before a table is licensed. The
// command stays up until SIGTERM or SIGINT.
//
// It prints one line on stdout once it listens, and nothing else there
// (Miniflare's log and the Worker's own console output go to stderr), so a
// supervisor can wait for that line:
//
//   local-api: listening on http://127.0.0.1:8787
//
// On SIGTERM (or SIGINT) it stops the isolate, removes its temp state
// directory and exits 0. A start that fails (a taken port, a bad argument)
// prints the reason on stderr, exits 1 and never prints the ready line; a
// bad argument exits at once, before Miniflare is even loaded.
//
// The D1 state is a fresh temp directory for each start: nothing is kept.
// Access bindings stay dummy and the isolate's outbound fetch is refused, so
// every admin route answers 401 and nothing reaches the network. The API
// sends no CORS headers: a browser must reach it on its own origin
// (tools/story-server with --local-api forwards /v1/* to it for the web E2E).
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import type { LocalApi } from "./server.ts";

/** The start of the one line printed on stdout once the server listens. */
export const READY_PREFIX = "local-api: listening on ";
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 8787;

export interface LocalApiOptions {
  host: string;
  port: number;
  /** False: seed no tide series (--no-tides). */
  tides: boolean;
}

/** The command line: a host, a port from 0 (a free port) to 65535, and the seed. */
export function parseArguments(argv: string[]): LocalApiOptions {
  let values: { host?: string; port?: string; "no-tides"?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      options: {
        host: { type: "string" },
        port: { type: "string" },
        "no-tides": { type: "boolean" },
      },
    }));
  } catch (error) {
    throw new Error("local-api: " + (error as Error).message, {
      cause: error,
    });
  }
  const host = values.host?.trim() || DEFAULT_HOST;
  const rawPort = values.port ?? String(DEFAULT_PORT);
  if (!/^(0|[1-9]\d{0,4})$/.test(rawPort) || Number(rawPort) > 65535) {
    throw new Error(
      "local-api: invalid --port value " +
        JSON.stringify(rawPort) +
        ": expected 0 (a free port) to 65535",
    );
  }
  return { host, port: Number(rawPort), tides: values["no-tides"] !== true };
}

/** Run the command; resolves with its exit code once it has stopped. */
async function main(argv: string[]): Promise<number> {
  let options: LocalApiOptions;
  try {
    options = parseArguments(argv);
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }

  // The server and its stop, shared by the start and the signal handler.
  let server: LocalApi | undefined;
  let stopped: Promise<number> | undefined;
  /** Stop the server once the start has settled; resolves with the exit code. */
  const shutdown = (): Promise<number> => {
    stopped ??= (async () => {
      // A start that failed on its own has nothing left to stop.
      await starting.catch(() => {});
      try {
        await server?.stop();
        return 0;
      } catch (error) {
        console.error("local-api: ERROR while stopping --", error);
        return 1;
      }
    })();
    return stopped;
  };
  /**
   * A signal handler receives no argument, so one function serves both. The
   * exit hook Miniflare would answer a signal with was set aside by the
   * start (gracefulSignals): this stop runs to the end.
   */
  const onSignal = (): void => {
    shutdown().then(
      (code) => process.exit(code),
      () => process.exit(1),
    );
  };
  const starting = (async () => {
    // Read only once the arguments hold: a bad argument has exited above,
    // before Miniflare, esbuild and the repository sources were loaded.
    const { startLocalApi } = await import("./server.ts");
    return startLocalApi(options);
  })().then((started) => {
    server = started;
    return started;
  });
  // The signals are caught in the same turn as the start begins, before any
  // of its work has run: a signal that arrives meanwhile still stops the
  // server as soon as it is up, state directory included. A stop can signal
  // the whole process group, so the same signal can arrive twice; shutdown()
  // runs once.
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);

  let api: LocalApi;
  try {
    api = await starting;
  } catch (error) {
    console.error("local-api: ERROR --", (error as Error).message);
    return 1;
  }
  if (stopped !== undefined) {
    // Stopped while it was starting: never announced, never left running.
    return stopped;
  }
  console.log(READY_PREFIX + api.url.origin);
  // Up until a signal: the exit happens in the signal handler.
  return new Promise<never>(() => {});
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error("local-api: ERROR --", error);
      process.exit(1);
    },
  );
}
