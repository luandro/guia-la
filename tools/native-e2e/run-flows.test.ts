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

/**
 * Behaviour of scripts/native-e2e/run-flows.sh (Phase 05, task 8) with fake
 * `adb` and `maestro` binaries on PATH: the repeat count is validated before
 * anything runs, the launch preparation fails closed, a failed iteration is
 * recorded and the loop keeps going, and the exit status is 0 only when every
 * iteration passed.
 */

const scriptPath = join(
  import.meta.dirname,
  "..",
  "..",
  "scripts",
  "native-e2e",
  "run-flows.sh",
);

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeExecutable(path: string, content: string): void {
  writeFileSync(path, content, "utf8");
  chmodSync(path, 0o755);
}

/**
 * What the fake `adb shell "pidof ...; echo rc=$?"` call does on one poll:
 * - gone: prints rc=1 (no process)
 * - alive: prints a pid and rc=0
 * - adb-error: exits non-zero (adb itself failed)
 * - no-marker: exits 0 but prints no rc= line
 * - rc-127: rc=127 (pidof itself is missing on the device)
 * - rc-10: rc=10 (a status that merely starts with "1")
 * - rc-1x: rc=1x (the status is not a number)
 * - gone-crlf: rc=1 terminated by CRLF, as adb may print it
 */
type PollOutcome =
  | "gone"
  | "alive"
  | "adb-error"
  | "no-marker"
  | "rc-127"
  | "rc-10"
  | "rc-1x"
  | "gone-crlf";

interface RunOptions {
  repeat: string;
  /** Make the fake `maestro` exit 1 on this call number (1-based). */
  failOnCall?: number;
  /** APP_ID passed to the script; null leaves it unset. */
  appId?: string | null;
  /** Outcome of each successive poll; the last entry repeats. Default gone. */
  polls?: PollOutcome[];
  /** Exit code of `adb shell pm clear`. */
  clearCode?: number;
}

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** results.tsv lines, or null when the script wrote none. */
  results: string[] | null;
  /** OUT_DIR the script was pointed at. */
  outDir: string;
  /** Scratch directory holding the fake binaries, APK and flow. */
  tempDir: string;
  /** One line per adb or maestro call, in order, or null when none ran. */
  calls: string[] | null;
}

function runFlows({
  repeat,
  failOnCall,
  appId = "la.guia.app.preview",
  polls = ["gone"],
  clearCode = 0,
}: RunOptions): RunResult {
  const temp = mkdtempSync(join(tmpdir(), "native-e2e-"));
  tempDirs.push(temp);
  const bin = join(temp, "bin");
  mkdirSync(bin);

  // Every call from both binaries lands in one log, in order, so a test can
  // check what ran before what.
  const callsLog = join(temp, "calls");
  const pollCounter = join(temp, "polls");
  const pollCases = polls
    .map((outcome, index) => `    ${index + 1}) outcome="${outcome}" ;;`)
    .join("\n");
  writeExecutable(
    join(bin, "adb"),
    [
      "#!/usr/bin/env bash",
      `printf '%s\\n' "$*" >> "${callsLog}"`,
      'if [ "$1" = "shell" ] && [ "$2" = "pm" ]; then',
      `  exit ${clearCode}`,
      "fi",
      'if [ "$1" = "shell" ] && [[ "$2" == pidof* ]]; then',
      `  counter="${pollCounter}"`,
      "  n=0",
      '  [ -f "$counter" ] && n=$(cat "$counter")',
      "  n=$((n + 1))",
      '  echo "$n" > "$counter"',
      '  case "$n" in',
      pollCases,
      `    *) outcome="${polls[polls.length - 1]}" ;;`,
      "  esac",
      '  case "$outcome" in',
      '    gone) echo "rc=1"; exit 0 ;;',
      '    alive) echo "4242"; echo "rc=0"; exit 0 ;;',
      '    adb-error) echo "adb: device offline" >&2; exit 1 ;;',
      '    no-marker) echo "4242"; exit 0 ;;',
      '    rc-127) echo "rc=127"; exit 0 ;;',
      '    rc-10) echo "rc=10"; exit 0 ;;',
      '    rc-1x) echo "rc=1x"; exit 0 ;;',
      '    gone-crlf) printf "rc=1\\r\\n"; exit 0 ;;',
      "  esac",
      "fi",
      "exit 0",
      "",
    ].join("\n"),
  );

  const counter = join(temp, "maestro-calls");
  writeExecutable(
    join(bin, "maestro"),
    [
      "#!/usr/bin/env bash",
      `printf '%s\\n' "$*" >> "${callsLog}"`,
      `counter="${counter}"`,
      "n=0",
      '[ -f "$counter" ] && n=$(cat "$counter")',
      "n=$((n + 1))",
      'echo "$n" > "$counter"',
      failOnCall === undefined
        ? ""
        : `if [ "$n" -eq ${failOnCall} ]; then exit 1; fi`,
      "exit 0",
      "",
    ].join("\n"),
  );

  const outDir = join(temp, "out");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    APK_PATH: join(temp, "app.apk"),
    OUT_DIR: outDir,
    GITHUB_STEP_SUMMARY: join(temp, "step-summary.md"),
    FLOW: join(temp, "smoke.yaml"),
    REPEAT: repeat,
  };
  if (appId !== null) {
    env.APP_ID = appId;
  }
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_")) delete env[key];
  }

  const result = spawnSync("bash", [scriptPath], {
    env,
    encoding: "utf8",
    timeout: 30_000,
  });

  const resultsPath = join(outDir, "results.tsv");
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    results: existsSync(resultsPath)
      ? readFileSync(resultsPath, "utf8").trimEnd().split("\n")
      : null,
    outDir,
    tempDir: temp,
    calls: existsSync(callsLog)
      ? readFileSync(callsLog, "utf8").trimEnd().split("\n")
      : null,
  };
}

function resultColumn(lines: string[]): string[] {
  return lines.slice(1).map((line) => line.split("\t")[1] ?? "");
}

function installCall(result: RunResult): string {
  return `install -r ${join(result.tempDir, "app.apk")}`;
}

function clearCall(appId = "la.guia.app.preview"): string {
  return `shell pm clear ${appId}`;
}

function pollCall(appId = "la.guia.app.preview"): string {
  return `shell pidof ${appId}; echo rc=$?`;
}

function maestroCall(result: RunResult, run: number): string {
  const dir = join(result.outDir, `run-${run}`);
  return `test ${join(result.tempDir, "smoke.yaml")} --format junit --output ${dir}.xml --test-output-dir ${dir} --debug-output ${dir} --flatten-debug-output`;
}

describe("run-flows.sh repeat validation", () => {
  it.each(["0", "21", "abc"])("rejects REPEAT=%s with exit 2", (repeat) => {
    const result = runFlows({ repeat });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("REPEAT");
    // Nothing ran: no adb install, no results file.
    expect(result.results).toBeNull();
    expect(result.calls).toBeNull();
  });

  it.each(["08", "00001", "999999999999999999999", " 5", "5 "])(
    "rejects non-canonical REPEAT=%j with exit 2 and runs nothing",
    (repeat) => {
      const result = runFlows({ repeat });

      expect(result.status).toBe(2);
      expect(result.stderr).toContain("REPEAT");
      expect(result.results).toBeNull();
      expect(result.calls).toBeNull();
    },
  );
});

describe("run-flows.sh app id validation", () => {
  it.each([
    "la.guia.app.preview; rm -rf /",
    "1bad.id",
    "la..guia",
    "la.guia.1app",
  ])("rejects APP_ID=%j with exit 2 and runs nothing", (appId) => {
    const result = runFlows({ repeat: "1", appId });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("APP_ID");
    expect(result.results).toBeNull();
    expect(result.calls).toBeNull();
  });
});

describe("run-flows.sh iterations", () => {
  it("records a failed iteration and keeps going", () => {
    const result = runFlows({ repeat: "3", failOnCall: 2 });

    expect(result.status).toBe(1);
    const lines = result.results ?? [];
    expect(lines[0]).toBe("run\tresult\tseconds\texit");
    expect(lines).toHaveLength(4);
    expect(resultColumn(lines)).toEqual(["pass", "fail", "pass"]);
    for (const line of lines.slice(1)) {
      expect(line.split("\t")[2]).toMatch(/^\d+$/);
    }
    expect(result.stdout).toContain("2/3");
  });

  it("exits 0 when every iteration passes", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    const lines = result.results ?? [];
    expect(lines).toHaveLength(3);
    expect(resultColumn(lines)).toEqual(["pass", "pass"]);
  });

  it("writes each run's screenshots and logs into the uploaded folder", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    const calls = (result.calls ?? []).filter((call) =>
      call.startsWith("test "),
    );
    expect(calls).toHaveLength(2);
    for (const [index, call] of calls.entries()) {
      const runDir = join(result.outDir, `run-${index + 1}`);
      expect(call).toContain(`--test-output-dir ${runDir}`);
      expect(call).toContain(`--debug-output ${runDir}`);
      expect(call).toContain("--flatten-debug-output");
    }
  });
});

describe("run-flows.sh launch preparation", () => {
  it("runs Maestro when the process is gone on the first poll", () => {
    const result = runFlows({ repeat: "1", polls: ["gone"] });

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      installCall(result),
      clearCall(),
      pollCall(),
      maestroCall(result, 1),
    ]);
  });

  it("polls until the process exits, then runs Maestro", () => {
    const result = runFlows({
      repeat: "1",
      polls: ["alive", "alive", "gone"],
    });

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      installCall(result),
      clearCall(),
      pollCall(),
      pollCall(),
      pollCall(),
      maestroCall(result, 1),
    ]);
  });

  it(
    "records 91 when the process never exits and continues",
    { timeout: 30_000 },
    () => {
      const polls: PollOutcome[] = [
        ...Array<PollOutcome>(20).fill("alive"),
        "gone",
      ];
      const result = runFlows({ repeat: "2", polls });

      expect(result.status).toBe(1);
      expect(result.results).toEqual([
        "run\tresult\tseconds\texit",
        "1\tfail\t0\t91",
        expect.stringMatching(/^2\tpass\t\d+\t0$/),
      ]);
      // Every call, in order: 20 polls for the first iteration, no Maestro,
      // then the second iteration starts clean and runs.
      expect(result.calls).toEqual([
        installCall(result),
        clearCall(),
        ...Array.from({ length: 20 }, () => pollCall()),
        clearCall(),
        pollCall(),
        maestroCall(result, 2),
      ]);
    },
  );

  it("records 90 when adb fails on a poll and continues", () => {
    const result = runFlows({
      repeat: "2",
      polls: ["adb-error", "gone"],
    });

    expect(result.status).toBe(1);
    expect(result.results).toEqual([
      "run\tresult\tseconds\texit",
      "1\tfail\t0\t90",
      expect.stringMatching(/^2\tpass\t\d+\t0$/),
    ]);
    expect(result.calls).toEqual([
      installCall(result),
      clearCall(),
      pollCall(),
      clearCall(),
      pollCall(),
      maestroCall(result, 2),
    ]);
  });

  it("records 90 when the poll output has no marker", () => {
    const result = runFlows({ repeat: "1", polls: ["no-marker"] });

    expect(result.status).toBe(1);
    expect(result.results).toEqual([
      "run\tresult\tseconds\texit",
      "1\tfail\t0\t90",
    ]);
    expect(result.calls).toEqual([
      installCall(result),
      clearCall(),
      pollCall(),
    ]);
  });

  it.each<PollOutcome>(["rc-127", "rc-10", "rc-1x"])(
    "records 90 for the unexpected pidof status %s and skips Maestro",
    (outcome) => {
      const result = runFlows({ repeat: "2", polls: [outcome, "gone"] });

      expect(result.status).toBe(1);
      expect(result.results).toEqual([
        "run\tresult\tseconds\texit",
        "1\tfail\t0\t90",
        expect.stringMatching(/^2\tpass\t\d+\t0$/),
      ]);
      // The first iteration stops after one poll and runs no Maestro; the
      // second starts clean and runs.
      expect(result.calls).toEqual([
        installCall(result),
        clearCall(),
        pollCall(),
        clearCall(),
        pollCall(),
        maestroCall(result, 2),
      ]);
    },
  );

  it("treats a CRLF-terminated rc=1 as the process being gone", () => {
    const result = runFlows({ repeat: "1", polls: ["gone-crlf"] });

    expect(result.status).toBe(0);
    expect(result.results).toEqual([
      "run\tresult\tseconds\texit",
      expect.stringMatching(/^1\tpass\t\d+\t0$/),
    ]);
    expect(result.calls).toEqual([
      installCall(result),
      clearCall(),
      pollCall(),
      maestroCall(result, 1),
    ]);
  });
});

describe("run-flows.sh app state", () => {
  it("clears the app state before every iteration", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    // Ignore the install and the pidof polls: the clear and the Maestro run
    // must alternate, clear first, for every iteration.
    const calls = (result.calls ?? []).filter(
      (call) => !call.startsWith("install ") && !call.includes("pidof"),
    );
    expect(calls).toHaveLength(4);
    for (const index of [0, 2]) {
      expect(calls[index]).toBe("shell pm clear la.guia.app.preview");
    }
    for (const index of [1, 3]) {
      expect(calls[index]).toMatch(/^test /);
    }
  });

  it("records a failed clear and skips Maestro for every iteration", () => {
    const result = runFlows({ repeat: "2", clearCode: 3 });

    expect(result.status).toBe(1);
    expect(result.results).toEqual([
      "run\tresult\tseconds\texit",
      "1\tfail\t0\t3",
      "2\tfail\t0\t3",
    ]);
    // Only the install and the two clears: no poll, no Maestro.
    expect(result.calls).toEqual([
      installCall(result),
      clearCall(),
      clearCall(),
    ]);
  });

  it("requires APP_ID", () => {
    const result = runFlows({ repeat: "1", appId: null });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("APP_ID");
    expect(result.results).toBeNull();
  });
});
