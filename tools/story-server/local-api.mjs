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
// A killed command cannot clean up, so its temporary files go to a directory
// made here (its TMPDIR), which is removed once it has exited, however it did.
// The runtime it started (workerd) would live on, so it is killed with it.
//
// The command is TypeScript over repository sources: it is run with the
// repository's resolve hook (as `pnpm compose` is), from the repository root.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");

/** The one line the command prints on stdout once it listens. */
export const READY_LINE = /^local-api: listening on (http:\/\/\S+)$/m;

/** How long the command gets after SIGTERM before it is killed. */
export const STOP_GRACE_MS = 20_000;

/** Every process below `pid` in a `ps -o pid=,ppid=` listing. */
export function descendants(pid, listing) {
  // No pid, no process: undefined would match a line without a parent, and
  // with it everything on the machine.
  if (!Number.isInteger(pid)) return [];
  const pairs = listing
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s*$/.exec(line))
    .filter((match) => match !== null)
    .map(([, child, parent]) => [Number(child), Number(parent)]);
  const found = [];
  let parents = [pid];
  while (parents.length > 0) {
    parents = pairs
      .filter(([, parent]) => parents.includes(parent))
      .map(([child]) => child);
    found.push(...parents);
  }
  return found;
}

/** Every process there is, from ps: /proc exists only on Linux. */
function processList() {
  const list = spawnSync("ps", ["-A", "-o", "pid=,ppid="], {
    encoding: "utf8",
  });
  return list.status === 0 ? list.stdout : "";
}

/** Kill `command` and everything it started. */
function killTree(command) {
  const below = descendants(command.pid, processList());
  command.kill("SIGKILL");
  for (const pid of below) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // It ended by itself.
    }
  }
}

/**
 * Start the local API command and wait for its ready line.
 *
 * @param {{ cwd?: string, stderr?: (text: string) => void, signal?: AbortSignal, graceMs?: number, tides?: boolean }} [options]
 *   cwd: the repository root to run from (default: this repository's);
 *   stderr: receives the command's stderr (default: this process's stderr);
 *   signal: cancels a start in flight, stopping the child before rejecting;
 *   graceMs: the time between SIGTERM and SIGKILL (default: STOP_GRACE_MS);
 *   tides: false seeds no tide series (--no-tides).
 * @returns {Promise<{ url: URL, exited: Promise<{ code: number | null, signal: NodeJS.Signals | null }>, stop(): Promise<{ code: number | null, signal: NodeJS.Signals | null }> }>}
 *   Resolves once the command listens; rejects when it exits, cannot be
 *   spawned or is cancelled before its ready line.
 */
export async function startLocalApi(options = {}) {
  const cwd = options.cwd ?? repoRoot;
  const stderr = options.stderr ?? ((text) => process.stderr.write(text));
  const signal = options.signal;
  const graceMs = options.graceMs ?? STOP_GRACE_MS;
  const temp = mkdtempSync(join(tmpdir(), "story-server-api-"));
  // The runtime under a killed command can still be letting go of its files.
  const removeTemp = () =>
    rm(temp, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    }).catch((error) => {
      stderr(`story-server: could not remove ${temp}: ${error.message}\n`);
    });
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
    {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, TMPDIR: temp },
    },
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
  // Both answers wait for the clean-up: a caller that has seen the command end
  // finds nothing left of it.
  const exited = new Promise((resolvePromise) =>
    command.once("exit", (code, signalled) => {
      const before = !settled;
      settled = true;
      detachAbort();
      void removeTemp().then(() => {
        if (before) {
          settleReady.rejectPromise(
            new Error(
              `the local API exited (${code ?? signalled}) before its ready line`,
            ),
          );
        }
        resolvePromise({ code, signal: signalled });
      });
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
      void removeTemp().then(() => settleReady.rejectPromise(error));
    }
  });

  let stopping;
  const stop = () => {
    stopping ??= (async () => {
      if (command.exitCode === null && command.signalCode === null) {
        command.kill("SIGTERM");
      }
      const timer = setTimeout(() => killTree(command), graceMs);
      const exit = await exited;
      clearTimeout(timer);
      return exit;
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
