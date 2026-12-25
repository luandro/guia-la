import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  READY_PREFIX,
} from "../local-api/local-api.ts";

/**
 * Behaviour of scripts/native-e2e/local-api.sh (M4b) with a fake `node` on
 * PATH in place of the local API command: the start returns only once the
 * server printed its one ready line, a server that exits or never listens
 * fails the start and is stopped, the stop is what ends a server that
 * started, and the stop after a failed start has nothing to do.
 *
 * Failure classes: (1) a job whose flows read an API that is not listening
 * yet; (2) a start that reads the beginning of a line as the ready line;
 * (3) a server left running past its job, or two on one port; (4) a stop
 * that fails the job after a failed start, or that signals a pid it never
 * started; (5) a command or ready line that drifted from local-api.ts.
 */

const scriptPath = join(
  import.meta.dirname,
  "..",
  "..",
  "scripts",
  "native-e2e",
  "local-api.sh",
);
const localApiPath = join(
  import.meta.dirname,
  "..",
  "local-api",
  "local-api.ts",
);

const tempDirs: string[] = [];
/** Every pid file a harness may have left, so no fake server outlives a test. */
const pidFiles: string[] = [];

afterAll(() => {
  for (const pidFile of pidFiles) {
    if (!existsSync(pidFile)) continue;
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already gone.
      }
    }
  }
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeExecutable(path: string, content: string): void {
  writeFileSync(path, content, "utf8");
  chmodSync(path, 0o755);
}

/**
 * What the fake `node` does in place of tools/local-api/local-api.ts:
 * - ready: prints Miniflare's line to stderr, then the ready line, and
 *   stays up until SIGTERM
 * - slow: the same, after more than a second of bundling and seeding
 * - lookalike: stays up, but prints only a line that starts like the
 *   ready line and goes on
 * - other-port: stays up, but prints the ready line of the next port
 * - exits: fails at once, the way a taken port does (status 3)
 * - ignores-sigterm: stays up whatever it is sent
 */
type ApiBehaviour =
  "ready" | "slow" | "lookalike" | "other-port" | "exits" | "ignores-sigterm";

const nodeStub = [
  "#!/usr/bin/env bash",
  `printf '%s\\n' "$*" >> "$STUB_CALLS_LOG"`,
  "port=",
  "while [ $# -gt 0 ]; do",
  '  if [ "$1" = "--port" ]; then port="$2"; fi',
  "  shift",
  "done",
  'case "$STUB_API" in',
  "  slow) sleep 1.5 ;;",
  "esac",
  'case "$STUB_API" in',
  '  exits) echo "local-api: ERROR -- port $port is taken" >&2; echo "workerd: failed to bind" >&2; exit 3 ;;',
  '  lookalike) echo "local-api: listening on http://127.0.0.1:$port (still seeding)" ;;',
  '  other-port) echo "local-api: listening on http://127.0.0.1:$((port + 1))" ;;',
  '  *) echo "Miniflare: starting workerd" >&2; echo "local-api: listening on http://127.0.0.1:$port" ;;',
  "esac",
  'case "$STUB_API" in',
  '  ignores-sigterm) trap "" TERM ;;',
  '  *) trap \'sleep 0.2; printf "sigterm %s\\n" "$port" >> "$STUB_SIGNALS"; exit 0\' TERM ;;',
  "esac",
  "while true; do sleep 0.1; done",
  "",
].join("\n");

interface RunOptions {
  /** How the fake `node` behaves. Default ready. */
  api?: ApiBehaviour;
  /** Make `sleep` return at once, so a timeout costs no wall time. */
  fastSleep?: boolean;
  /** LOCAL_API_START_SECONDS passed to the script; null leaves it unset. */
  startSeconds?: string | null;
}

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

interface Harness {
  /** The directory the script keeps its pid file and its logs in. */
  stateDir: string;
  pidFile: string;
  /** The server's stdout: the one ready line, nothing else. */
  log: string;
  /** The server's stderr: Miniflare's and the Worker's output. */
  errLog: string;
  /** Run the script once with these arguments. */
  run(args: string[], options?: RunOptions): RunResult;
  /** The command lines the fake `node` was started with, in order. */
  calls(): string[];
  /** The ports of the fake servers that received SIGTERM. */
  signalled(): string[];
}

function harness(): Harness {
  const temp = mkdtempSync(join(tmpdir(), "native-e2e-local-api-"));
  tempDirs.push(temp);
  const bin = join(temp, "bin");
  mkdirSync(bin);
  writeExecutable(join(bin, "node"), nodeStub);

  const fast = join(temp, "fast");
  const stateDir = join(temp, "state");
  const callsLog = join(temp, "calls");
  const signals = join(temp, "signals");
  pidFiles.push(join(stateDir, "local-api.pid"));

  const lines = (path: string): string[] =>
    existsSync(path) ? readFileSync(path, "utf8").trimEnd().split("\n") : [];

  return {
    stateDir,
    pidFile: join(stateDir, "local-api.pid"),
    log: join(stateDir, "local-api.log"),
    errLog: join(stateDir, "local-api.log.err"),
    run(
      args,
      {
        api = "ready",
        fastSleep = false,
        startSeconds = null,
      }: RunOptions = {},
    ) {
      let speed = "";
      if (fastSleep) {
        // The script's waits are polls on sleep: one that returns at once
        // brings every timeout forward.
        mkdirSync(fast, { recursive: true });
        writeExecutable(join(fast, "sleep"), "#!/bin/sh\nexit 0\n");
        speed = `${fast}:`;
      }
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        PATH: `${speed}${bin}:${process.env.PATH ?? ""}`,
        STUB_CALLS_LOG: callsLog,
        STUB_SIGNALS: signals,
        STUB_API: api,
      };
      delete env.LOCAL_API_START_SECONDS;
      if (startSeconds !== null) {
        env.LOCAL_API_START_SECONDS = startSeconds;
      }
      for (const key of Object.keys(env)) {
        if (key.startsWith("GIT_")) delete env[key];
      }

      const result = spawnSync("bash", [scriptPath, ...args], {
        env,
        encoding: "utf8",
        timeout: 30_000,
      });
      return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    },
    calls: () => lines(callsLog),
    signalled: () => lines(signals).map((line) => line.replace("sigterm ", "")),
  };
}

/** The pid of a process that has already exited. */
function deadPid(): string {
  const child = spawnSync("sh", ["-c", "echo $$"], { encoding: "utf8" });
  return child.stdout.trim();
}

const port = String(DEFAULT_PORT);
const origin = `http://${DEFAULT_HOST}:${DEFAULT_PORT}`;
const readyLine = READY_PREFIX + origin;
/** The command the script starts, as the fake `node` receives it. */
const commandLine = `--import ./tools/d1-parity/ts-resolve.mjs tools/local-api/local-api.ts --host ${DEFAULT_HOST} --port ${port}`;

/** Block until no process answers for `pid`, at most 10 seconds. */
function waitUntilGone(pid: number): void {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let polls = 0; polls < 200; polls += 1) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    Atomics.wait(pause, 0, 0, 50);
  }
  throw new Error(`process ${pid} is still there`);
}

describe("local-api.sh arguments", () => {
  it.each<[string[]]>([
    [[]],
    [["brew", "/tmp/api", port]],
    [["start"]],
    [["start", "/tmp/api"]],
    [["stop"]],
  ])("rejects the arguments %j with exit 2 and starts nothing", (args) => {
    const h = harness();
    const result = h.run(args);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("usage:");
    expect(h.calls()).toEqual([]);
  });

  it.each(["0", "08", "301", "abc", " 1", "1; rm -rf /"])(
    "rejects LOCAL_API_START_SECONDS=%j with exit 2 and starts nothing",
    (startSeconds) => {
      const h = harness();
      const result = h.run(["start", h.stateDir, port], { startSeconds });

      expect(result.status).toBe(2);
      expect(result.stderr).toContain("LOCAL_API_START_SECONDS");
      expect(h.calls()).toEqual([]);
      expect(existsSync(h.pidFile)).toBe(false);
    },
  );

  it.each(["0", "08", "65536", "8787; rm -rf /", " 8787"])(
    "rejects the port %j with exit 2 and starts nothing",
    (badPort) => {
      const h = harness();
      const result = h.run(["start", h.stateDir, badPort]);

      expect(result.status).toBe(2);
      expect(result.stderr).toContain("port");
      expect(h.calls()).toEqual([]);
      expect(existsSync(h.pidFile)).toBe(false);
    },
  );
});

describe("local-api.sh start", () => {
  it("starts the documented command and returns once it has listened", () => {
    const h = harness();
    const result = h.run(["start", h.stateDir, port]);

    expect(result.status).toBe(0);
    expect(h.calls()).toEqual([commandLine]);
    // stdout holds the one ready line, and nothing else there.
    expect(readFileSync(h.log, "utf8")).toBe(`${readyLine}\n`);
    expect(readFileSync(h.errLog, "utf8")).toContain(
      "Miniflare: starting workerd",
    );
    expect(result.stdout).toContain(readyLine);
    expect(Number(readFileSync(h.pidFile, "utf8"))).toBeGreaterThan(0);
  });

  it("waits for the ready line however long the start takes", () => {
    const h = harness();
    const result = h.run(["start", h.stateDir, port], { api: "slow" });

    // The line comes 1.5 s after the command starts: a start that returned
    // at once would have failed here.
    expect(result.status).toBe(0);
    expect(readFileSync(h.log, "utf8")).toBe(`${readyLine}\n`);
  });

  it("passes the port it is given to the command and to the ready line", () => {
    const h = harness();
    const result = h.run(["start", h.stateDir, "9876"]);

    expect(result.status).toBe(0);
    expect(h.calls()).toEqual([
      commandLine.replace(`--port ${port}`, "--port 9876"),
    ]);
    expect(readFileSync(h.log, "utf8")).toBe(
      `${READY_PREFIX}http://${DEFAULT_HOST}:9876\n`,
    );
  });

  it("fails naming the status when the server exits before it listens", () => {
    const h = harness();
    const result = h.run(["start", h.stateDir, port], { api: "exits" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "exited with status 3 before it printed its ready line",
    );
    // Both logs are shown: the command's reason and the runtime's.
    expect(result.stderr).toContain(`port ${port} is taken`);
    expect(result.stderr).toContain("workerd: failed to bind");
    expect(existsSync(h.pidFile)).toBe(false);
  });

  it.each(["lookalike", "other-port"] as const)(
    "does not take a %s line for the ready line, and stops the server",
    (api) => {
      const h = harness();
      const result = h.run(["start", h.stateDir, port], {
        api,
        fastSleep: true,
        startSeconds: "1",
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("did not print its ready line");
      expect(result.stderr).toContain("within 1 seconds");
      expect(result.stderr).toContain(readyLine);
      expect(existsSync(h.pidFile)).toBe(false);
      expect(h.signalled()).toEqual([port]);
    },
  );

  it("refuses to start a second server while one is running", () => {
    const h = harness();

    expect(h.run(["start", h.stateDir, port]).status).toBe(0);
    const again = h.run(["start", h.stateDir, port]);

    expect(again.status).toBe(2);
    expect(again.stderr).toContain("already running");
    expect(h.calls()).toHaveLength(1);
  });

  it("starts over a pid file whose process is gone", () => {
    const h = harness();
    mkdirSync(h.stateDir, { recursive: true });
    writeFileSync(h.pidFile, `${deadPid()}\n`, "utf8");

    const result = h.run(["start", h.stateDir, port]);

    expect(result.status).toBe(0);
    expect(h.calls()).toEqual([commandLine]);
  });
});

describe("local-api.sh stop", () => {
  it("ends the server with SIGTERM and removes its pid file", () => {
    const h = harness();
    h.run(["start", h.stateDir, port]);

    const result = h.run(["stop", h.stateDir]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("stopped");
    expect(h.signalled()).toEqual([port]);
    expect(existsSync(h.pidFile)).toBe(false);
  });

  it("has nothing to stop after a failed start", () => {
    // The stop step runs after every outcome of the job, a failed start
    // included: there it must not fail the job a second time.
    const h = harness();
    expect(h.run(["start", h.stateDir, port], { api: "exits" }).status).toBe(1);

    const result = h.run(["stop", h.stateDir]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("nothing to stop");
  });

  it("has nothing to stop when no start ever ran", () => {
    const h = harness();

    const result = h.run(["stop", h.stateDir]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("nothing to stop");
  });

  it("only clears the pid file when the server is already gone", () => {
    const h = harness();
    h.run(["start", h.stateDir, port]);
    const pid = Number(readFileSync(h.pidFile, "utf8"));
    process.kill(pid, "SIGKILL");
    // Gone means reaped: until then the pid still answers signal 0.
    waitUntilGone(pid);

    const result = h.run(["stop", h.stateDir]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("not running any more");
    expect(existsSync(h.pidFile)).toBe(false);
    expect(h.signalled()).toEqual([]);
  });

  it("kills a server that ignores SIGTERM, says so and fails the step", () => {
    const h = harness();
    h.run(["start", h.stateDir, port], { api: "ignores-sigterm" });

    const result = h.run(["stop", h.stateDir], { fastSleep: true });

    // The job is ending anyway, but a server that would not stop is a
    // defect to see, not a warning.
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("ignored SIGTERM for 15 seconds");
    expect(existsSync(h.pidFile)).toBe(false);
  });

  it("never signals a pid file that holds no pid", () => {
    const h = harness();
    mkdirSync(h.stateDir, { recursive: true });
    writeFileSync(h.pidFile, "la.guia.app.preview; rm -rf /\n", "utf8");

    const result = h.run(["stop", h.stateDir]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("does not hold a pid");
    expect(existsSync(h.pidFile)).toBe(true);
  });
});

describe("local-api.sh stays with the command it starts", () => {
  it("starts the command local-api.ts documents, and waits for its line", () => {
    // The header of tools/local-api/local-api.ts is the reference for both;
    // when it changes, this fails before a workflow does.
    const header = readFileSync(localApiPath, "utf8");
    const command = header.match(/^\/\/   (node --import \S+ \S+) \\$/m);
    const documented = header.match(/^\/\/   (local-api: listening on \S+)$/m);
    if (!command || !documented) {
      throw new Error(
        "local-api.ts no longer documents its command or its ready line",
      );
    }
    // An absent script must fail here, not stop this file from loading.
    const script = existsSync(scriptPath)
      ? readFileSync(scriptPath, "utf8")
      : "";

    // The script writes the documented command, with its host and the port
    // it was given, and waits for the documented line, up to its last colon.
    expect(script).toContain(`${command[1]} --host `);
    expect(script).toContain(
      `ready="${documented[1].replace(/:\d+$/, ":$port")}"`,
    );
  });

  it("defaults the ready-line timeout to 60 seconds and names the real limit", () => {
    const script = existsSync(scriptPath)
      ? readFileSync(scriptPath, "utf8")
      : "";

    expect(script).toContain('start_seconds="${LOCAL_API_START_SECONDS:-60}"');
    expect(script).toContain("within $start_seconds seconds");
    expect(script).not.toContain("within 10 seconds");
  });
});
