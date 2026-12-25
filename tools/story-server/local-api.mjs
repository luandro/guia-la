// The local API as a child process, for the web E2E server
// (story-server.mjs --local-api).
//
// startLocalApi() runs tools/local-api/local-api.ts, waits for the one ready
// line it prints on stdout and resolves with its address. Everything the
// command writes to stderr is passed on (its log and the Worker's own console
// output). stop() sends SIGTERM, the signal the command stops cleanly on, and
// resolves once it has exited; a command that ignores the signal is killed
// after a grace period, so it never outlives this process.
//
// The command is TypeScript over repository sources: it is run with the
// repository's resolve hook (as `pnpm compose` is), from the repository root.

import { spawn } from "node:child_process";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");

/** The one line the command prints on stdout once it listens. */
export const READY_LINE = /^local-api: listening on (http:\/\/\S+)$/m;

/** How long the command gets after SIGTERM before it is killed. */
export const STOP_GRACE_MS = 20_000;

/**
 * Start the local API command and wait for its ready line.
 *
 * @param {{ cwd?: string, stderr?: (text: string) => void, signal?: AbortSignal, tides?: boolean }} [options]
 *   cwd: the repository root to run from (default: this repository's);
 *   stderr: receives the command's stderr (default: this process's stderr);
 *   tides: false seeds no tide series (--no-tides);
 *   signal: cancels a start in flight, stopping the child before rejecting.
 * @returns {Promise<{ url: URL, exited: Promise<{ code: number | null, signal: NodeJS.Signals | null }>, stop(): Promise<{ code: number | null, signal: NodeJS.Signals | null }> }>}
 *   Resolves once the command listens; rejects when it exits, cannot be
 *   spawned or is cancelled before its ready line.
 */
export async function startLocalApi(options = {}) {
  const cwd = options.cwd ?? repoRoot;
  const stderr = options.stderr ?? ((text) => process.stderr.write(text));
  const signal = options.signal;
  const command = spawn(
    process.execPath,
    [
      // --import takes a specifier: a relative one must start with "./".
      "--import",
      `.${sep}${join("tools", "d1-parity", "ts-resolve.mjs")}`,
      join("tools", "local-api", "local-api.ts"),
      // The loopback only, and a free port: the ready line names it.
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      ...(options.tides === false ? ["--no-tides"] : []),
    ],
    { cwd, stdio: ["ignore", "pipe", "pipe"] },
  );

  let settled = false;
  let stopOnAbort;
  const detachAbort = () => {
    if (stopOnAbort !== undefined) {
      signal?.removeEventListener("abort", stopOnAbort);
      stopOnAbort = undefined;
    }
  };
  let settleReady;
  const ready = new Promise((resolvePromise, rejectPromise) => {
    settleReady = { resolvePromise, rejectPromise };
  });
  const exited = new Promise((resolvePromise) =>
    command.once("exit", (code, signalled) => {
      if (!settled) {
        settled = true;
        detachAbort();
        settleReady.rejectPromise(
          new Error(
            `the local API exited (${code ?? signalled}) before its ready line`,
          ),
        );
      }
      resolvePromise({ code, signal: signalled });
    }),
  );
  command.stdout.setEncoding("utf8");
  let stdout = "";
  command.stdout.on("data", (chunk) => {
    stdout += chunk;
    const address = READY_LINE.exec(stdout)?.[1];
    if (address !== undefined && !settled) {
      settled = true;
      detachAbort();
      settleReady.resolvePromise(new URL(address));
    }
  });
  command.stderr.setEncoding("utf8");
  command.stderr.on("data", stderr);
  // A command that cannot be spawned has no exit to wait for.
  command.once("error", (error) => {
    if (!settled) {
      settled = true;
      detachAbort();
      settleReady.rejectPromise(error);
    }
  });

  let stopping;
  const stop = () => {
    stopping ??= (async () => {
      if (command.exitCode === null && command.signalCode === null) {
        command.kill("SIGTERM");
      }
      let timer;
      const grace = new Promise((resolvePromise) => {
        timer = setTimeout(() => {
          command.kill("SIGKILL");
          resolvePromise({ code: null, signal: "SIGKILL" });
        }, STOP_GRACE_MS);
      });
      void exited.then(() => clearTimeout(timer));
      return Promise.race([exited, grace]);
    })();
    return stopping;
  };

  if (signal !== undefined) {
    stopOnAbort = () => {
      void stop().then(() => {
        if (!settled) {
          settled = true;
          settleReady.rejectPromise(
            new Error("the local API start was cancelled"),
          );
        }
      });
    };
    if (signal.aborted) stopOnAbort();
    else signal.addEventListener("abort", stopOnAbort, { once: true });
  }

  return { url: await ready, exited, stop };
}
