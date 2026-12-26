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
 * Behaviour of scripts/native-e2e/run-flows-ios.sh (M4a) with fake `xcrun`,
 * `simctl` and `maestro` binaries on PATH: the inputs are validated before
 * anything runs, the simulator is picked from the JSON device list, the app
 * is reinstalled before every iteration, every iteration is recorded and the
 * script waits for the recording to finish, a failed iteration is recorded
 * and the loop keeps going, and the exit status is 0 only when every
 * iteration passed.
 */

const scriptPath = join(
  import.meta.dirname,
  "..",
  "..",
  "scripts",
  "native-e2e",
  "run-flows-ios.sh",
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

const appId = "la.guia.app.preview";
// The iPhone comes after the iPad: the script must select by name, not take
// the first device of the list.
const iPad = "BBBBBBBB-1111-2222-3333-444444444444";
const phone = "AAAAAAAA-1111-2222-3333-444444444444";
const secondPhone = "CCCCCCCC-1111-2222-3333-444444444444";
const watch = "DDDDDDDD-1111-2222-3333-444444444444";

const deviceList = {
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [
      { udid: iPad, name: "iPad Pro 13-inch (M4)", isAvailable: true },
      { udid: phone, name: "iPhone 17 Pro", isAvailable: true },
      { udid: secondPhone, name: "iPhone 17", isAvailable: true },
    ],
    "com.apple.CoreSimulator.SimRuntime.watchOS-26-0": [
      { udid: watch, name: "Apple Watch Series 10", isAvailable: true },
    ],
  },
};

/** What the fake `simctl list devices available --json` prints. */
type DeviceList =
  | "default"
  | "no-phone"
  /** An iPhone without a udid must not be picked. */
  | "phone-without-udid";

function deviceListJson(list: DeviceList): string {
  if (list === "default") return JSON.stringify(deviceList);
  if (list === "no-phone") {
    return JSON.stringify({
      devices: {
        "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [
          { udid: iPad, name: "iPad Pro 13-inch (M4)", isAvailable: true },
        ],
        "com.apple.CoreSimulator.SimRuntime.watchOS-26-0": [
          { udid: watch, name: "Apple Watch Series 10", isAvailable: true },
        ],
      },
    });
  }
  return JSON.stringify({
    devices: {
      "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [
        { udid: iPad, name: "iPad Pro 13-inch (M4)", isAvailable: true },
        { udid: "", name: "iPhone 17 Pro", isAvailable: true },
      ],
    },
  });
}

interface RunOptions {
  repeat: string;
  /** APP_ID passed to the script; null leaves it unset. */
  appId?: string | null;
  /** APP_PATH: default is an existing bundle, missing a path that is not
   * there and null leaves the variable unset. */
  appPath?: "default" | "missing" | null;
  /** Device list the fake `simctl list` prints. Default the full list. */
  devices?: DeviceList;
  /** Make `simctl list` print this text instead of JSON. */
  listOutput?: string;
  /** Make the fake `maestro` exit 1 on this call number (1-based). */
  failOnCall?: number;
  /** Exit code of `simctl install`. */
  installCode?: number;
  /** Exit code of `simctl boot`. */
  bootCode?: number;
  /** Exit code of `simctl bootstatus`. */
  bootstatusCode?: number;
  /** Make the fake recorder ignore SIGINT. */
  recorderIgnoresSigint?: boolean;
  /** OUT_DIR and FLOW: null leaves the variable unset. */
  outDir?: "default" | null;
  flow?: "default" | null;
  /** MAESTRO_DRIVER_STARTUP_TIMEOUT in ms; undefined leaves the variable
   * unset. */
  driverTimeout?: string;
}

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** results.tsv lines, or null when the script wrote none. */
  results: string[] | null;
  /** The step summary, or null when the script wrote none. */
  summary: string | null;
  /** OUT_DIR the script was pointed at. */
  outDir: string;
  /** Scratch directory holding the fake binaries, the app and the flow. */
  tempDir: string;
  /** One line per xcrun, simctl or maestro call, in order, or null. */
  calls: string[] | null;
  /** MAESTRO_DRIVER_STARTUP_TIMEOUT the fake `maestro` saw on each of its
   * calls, in order, or null. */
  driverTimeouts: string[] | null;
  /** Content of run-<n>.mp4 per iteration number (1-based). */
  videos: (string | null)[];
}

const xcrunStub = [
  "#!/usr/bin/env bash",
  // The script resolves simctl once and calls it by that path: the recorder
  // is started by the path, not through a launcher.
  `printf 'xcrun %s\\n' "$*" >> "$STUB_CALLS_LOG"`,
  'if [ "$*" = "--find simctl" ]; then',
  `  printf '%s\\n' "$STUB_SIMCTL"`,
  "  exit 0",
  "fi",
  'echo "stub xcrun: only --find simctl is supported (got: $*)" >&2',
  "exit 64",
  "",
].join("\n");

const simctlStub = [
  "#!/usr/bin/env bash",
  `printf '%s\\n' "$*" >> "$STUB_CALLS_LOG"`,
  'case "$1" in',
  "  list)",
  `  if [ -n "$STUB_LIST_TEXT" ]; then`,
  `    printf '%s\\n' "$STUB_LIST_TEXT"`,
  "  else",
  `    printf '%s\\n' "$STUB_DEVICES_JSON"`,
  "  fi",
  "  ;;",
  "  boot)",
  `  exit "$STUB_BOOT_CODE" ;;`,
  "  bootstatus)",
  `  exit "$STUB_BOOTSTATUS_CODE" ;;`,
  "  uninstall)",
  "  exit 0 ;;",
  "  install)",
  `  exit "$STUB_INSTALL_CODE" ;;`,
  "  io)",
  // $1 io, $2 udid, $3 recordVideo, $4 --force, $5 the video file.
  '  video="$5"',
  '  echo started > "$video"',
  '  if [ -n "${STUB_IGNORE_SIGINT:-}" ]; then',
  "    trap '' INT",
  "    while true; do sleep 0.1; done",
  "  fi",
  "  # SIGINT finishes the file 0.3 s later: a caller that sends the signal",
  "  # and walks on finds no last line.",
  '  trap \'sleep 0.3; echo finished >> "$video"; printf "sigint %s\\n" "$video" >> "$STUB_CALLS_LOG"; exit 0\' INT',
  "  while true; do sleep 0.1; done",
  "  ;;",
  '  *) echo "stub simctl: unexpected command $*" >&2; exit 65 ;;',
  "esac",
  "",
].join("\n");

const maestroStub = [
  "#!/usr/bin/env bash",
  `printf '%s\\n' "$*" >> "$STUB_CALLS_LOG"`,
  `printf '%s\\n' "\${MAESTRO_DRIVER_STARTUP_TIMEOUT:-unset}" >> "$STUB_TIMEOUT_LOG"`,
  'counter="$STUB_MAESTRO_CALLS"',
  "n=0",
  '[ -f "$counter" ] && n=$(cat "$counter")',
  "n=$((n + 1))",
  'echo "$n" > "$counter"',
  'if [ "$n" -eq "$STUB_FAIL_ON_CALL" ]; then exit 1; fi',
  "exit 0",
  "",
].join("\n");

function runFlows({
  repeat,
  appId: appIdOption = appId,
  appPath = "default",
  devices = "default",
  listOutput = "",
  failOnCall = 0,
  installCode = 0,
  bootCode = 0,
  bootstatusCode = 0,
  recorderIgnoresSigint = false,
  outDir: outDirOption = "default",
  flow = "default",
  driverTimeout,
}: RunOptions): RunResult {
  const temp = mkdtempSync(join(tmpdir(), "native-e2e-ios-"));
  tempDirs.push(temp);
  const bin = join(temp, "bin");
  mkdirSync(bin);

  // Every call from the three binaries lands in one log, in order, so a test
  // can check what ran before what.
  const callsLog = join(temp, "calls");
  const maestroCalls = join(temp, "maestro-calls");
  // The driver timeout goes to its own log: the calls log is compared as a
  // whole.
  const timeoutLog = join(temp, "driver-timeout");
  writeExecutable(join(bin, "xcrun"), xcrunStub);
  writeExecutable(join(bin, "simctl"), simctlStub);
  writeExecutable(join(bin, "maestro"), maestroStub);

  // The 15-second wait for a stuck recorder is 30 polls on sleep: a sleep
  // that returns at once brings the kill forward for the one test that
  // needs it.
  const sleepDir = join(temp, "sleep");
  if (recorderIgnoresSigint) {
    mkdirSync(sleepDir);
    writeExecutable(join(sleepDir, "sleep"), "#!/bin/sh\nexit 0\n");
  }

  const appDir = join(temp, "app");
  mkdirSync(appDir);
  const bundle = join(appDir, "guia.la.app");
  mkdirSync(bundle);

  const outDir = join(temp, "out");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${sleepDir}:${bin}:${process.env.PATH ?? ""}`,
    STUB_CALLS_LOG: callsLog,
    STUB_SIMCTL: join(bin, "simctl"),
    STUB_DEVICES_JSON: deviceListJson(devices),
    STUB_LIST_TEXT: listOutput,
    STUB_BOOT_CODE: String(bootCode),
    STUB_BOOTSTATUS_CODE: String(bootstatusCode),
    STUB_INSTALL_CODE: String(installCode),
    STUB_FAIL_ON_CALL: String(failOnCall),
    STUB_MAESTRO_CALLS: maestroCalls,
    STUB_TIMEOUT_LOG: timeoutLog,
    STUB_IGNORE_SIGINT: recorderIgnoresSigint ? "1" : "",
    APP_PATH: appPath === "missing" ? join(temp, "missing.app") : bundle,
    OUT_DIR: outDir,
    GITHUB_STEP_SUMMARY: join(temp, "step-summary.md"),
    FLOW: join(temp, "smoke.yaml"),
    REPEAT: repeat,
  };
  if (appPath === null) delete env.APP_PATH;
  if (outDirOption === null) delete env.OUT_DIR;
  if (flow === null) delete env.FLOW;
  // A limit set in this process must not hide what the script passes on.
  delete env.MAESTRO_DRIVER_STARTUP_TIMEOUT;
  if (driverTimeout !== undefined) {
    env.MAESTRO_DRIVER_STARTUP_TIMEOUT = driverTimeout;
  }
  if (appIdOption === null) {
    delete env.APP_ID;
  } else {
    env.APP_ID = appIdOption;
  }
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_")) delete env[key];
  }

  const result = spawnSync("bash", [scriptPath], {
    env,
    encoding: "utf8",
    timeout: 60_000,
  });

  const resultsPath = join(outDir, "results.tsv");
  const results = existsSync(resultsPath)
    ? readFileSync(resultsPath, "utf8").trimEnd().split("\n")
    : null;
  const summaryPath = join(temp, "step-summary.md");
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    results,
    summary: existsSync(summaryPath) ? readFileSync(summaryPath, "utf8") : null,
    outDir,
    tempDir: temp,
    calls: existsSync(callsLog)
      ? readFileSync(callsLog, "utf8").trimEnd().split("\n")
      : null,
    driverTimeouts: existsSync(timeoutLog)
      ? readFileSync(timeoutLog, "utf8").trimEnd().split("\n")
      : null,
    videos: (results ?? []).slice(1).map((_, index) => {
      const video = join(outDir, `run-${index + 1}.mp4`);
      return existsSync(video) ? readFileSync(video, "utf8").trimEnd() : null;
    }),
  };
}

function resultColumn(lines: string[]): string[] {
  return lines.slice(1).map((line) => line.split("\t")[1] ?? "");
}

function videoPath(result: RunResult, run: number): string {
  return join(result.outDir, `run-${run}.mp4`);
}

function findCall(): string {
  return "xcrun --find simctl";
}

function listCall(): string {
  return "list devices available --json";
}

function bootCall(udid = phone): string {
  return `boot ${udid}`;
}

function bootstatusCall(udid = phone): string {
  return `bootstatus ${udid} -b`;
}

function uninstallCall(): string {
  return `uninstall ${phone} ${appId}`;
}

function installCall(result: RunResult): string {
  return `install ${phone} ${join(result.tempDir, "app", "guia.la.app")}`;
}

function recordCall(result: RunResult, run: number): string {
  return `io ${phone} recordVideo --force ${videoPath(result, run)}`;
}

function sigintCall(result: RunResult, run: number): string {
  return `sigint ${videoPath(result, run)}`;
}

function maestroCall(result: RunResult, run: number): string {
  const dir = join(result.outDir, `run-${run}`);
  return `test --device ${phone} ${join(result.tempDir, "smoke.yaml")} --format junit --output ${dir}.xml --test-output-dir ${dir} --debug-output ${dir} --flatten-debug-output`;
}

/** Every call before the first iteration. */
const setupCalls = [findCall(), listCall(), bootCall(), bootstatusCall()];

describe("run-flows-ios.sh repeat validation", () => {
  it.each(["0", "21", "abc"])("rejects REPEAT=%s with exit 2", (repeat) => {
    const result = runFlows({ repeat });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("REPEAT");
    // Nothing ran: no simulator call, no results file.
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

describe("run-flows-ios.sh input validation", () => {
  it.each([
    "la.guia.app.preview; rm -rf /",
    "la.guia.app.preview --force",
    "la.guia.app$(id)",
    "la..guia",
    ".la.guia",
    "la.guia.",
    "la",
  ])("rejects APP_ID=%j with exit 2 and runs nothing", (appIdValue) => {
    const result = runFlows({ repeat: "1", appId: appIdValue });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("APP_ID");
    expect(result.results).toBeNull();
    expect(result.calls).toBeNull();
  });

  it.each(["APP_PATH", "APP_ID", "OUT_DIR", "FLOW"] as const)(
    "requires %s",
    (name) => {
      const result = runFlows({
        repeat: "1",
        appId: name === "APP_ID" ? null : appId,
        appPath: name === "APP_PATH" ? null : "default",
        outDir: name === "OUT_DIR" ? null : "default",
        flow: name === "FLOW" ? null : "default",
      });

      expect(result.status).toBe(2);
      expect(result.stderr).toContain(`error: ${name} is required`);
      expect(result.results).toBeNull();
      expect(result.calls).toBeNull();
    },
  );

  it("rejects an APP_PATH that is not a directory", () => {
    const result = runFlows({ repeat: "1", appPath: "missing" });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("APP_PATH");
    expect(result.results).toBeNull();
    expect(result.calls).toBeNull();
  });

  it("accepts a hyphenated bundle id", () => {
    // Apple allows hyphens inside a bundle id segment.
    const result = runFlows({
      repeat: "1",
      appId: "la.guia-app.preview",
    });

    expect(result.status).toBe(0);
    expect(result.calls?.slice(0, setupCalls.length + 2)).toEqual([
      ...setupCalls,
      `uninstall ${phone} la.guia-app.preview`,
      `install ${phone} ${join(result.tempDir, "app", "guia.la.app")}`,
    ]);
  });
});

describe("run-flows-ios.sh simulator choice", () => {
  it("picks the first iPhone from the device list and boots it", () => {
    const result = runFlows({ repeat: "1" });

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      ...setupCalls,
      uninstallCall(),
      installCall(result),
      recordCall(result, 1),
      maestroCall(result, 1),
      sigintCall(result, 1),
    ]);
  });

  it.each(["no-phone", "phone-without-udid"] as const)(
    "fails with exit 2 and a message when no iPhone can be picked (%s)",
    (devices) => {
      const result = runFlows({ repeat: "1", devices });

      expect(result.status).toBe(2);
      expect(result.stderr).toContain("no available iPhone");
      expect(result.results).toBeNull();
      // The iPad is never booted.
      expect(result.calls).toEqual([findCall(), listCall()]);
    },
  );

  it("fails when the device list is not JSON", () => {
    const result = runFlows({ repeat: "1", listOutput: "not json" });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("simulator list");
    expect(result.results).toBeNull();
    expect(result.calls).toEqual([findCall(), listCall()]);
  });

  it("stops with the bootstatus exit code when the simulator does not boot", () => {
    const result = runFlows({ repeat: "2", bootstatusCode: 7 });

    expect(result.status).toBe(7);
    expect(result.results).toBeNull();
    expect(result.calls).toEqual(setupCalls);
  });

  it("goes on when boot reports the device already booted", () => {
    const result = runFlows({ repeat: "1", bootCode: 1 });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain("simctl boot exited 1");
    expect(result.calls).toContainEqual(bootstatusCall());
  });
});

describe("run-flows-ios.sh iterations", () => {
  it("reinstalls the app and records before every run", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    expect(result.calls).toEqual([
      ...setupCalls,
      uninstallCall(),
      installCall(result),
      recordCall(result, 1),
      maestroCall(result, 1),
      sigintCall(result, 1),
      uninstallCall(),
      installCall(result),
      recordCall(result, 2),
      maestroCall(result, 2),
      sigintCall(result, 2),
    ]);
  });

  it("exits 0 when every iteration passes", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.status).toBe(0);
    expect(result.results).toEqual([
      "run\tresult\tseconds\texit",
      expect.stringMatching(/^1\tpass\t\d+\t0$/),
      expect.stringMatching(/^2\tpass\t\d+\t0$/),
    ]);
    expect(result.stdout).toContain("2/2");
    // Each recording was waited for: its last line is written after SIGINT.
    expect(result.videos).toEqual(["started\nfinished", "started\nfinished"]);
    expect(result.summary).toContain("| 1 | pass |");
    expect(result.summary).toContain("| 2 | pass |");
  });

  it("records a failed iteration, keeps its video and keeps going", () => {
    const result = runFlows({ repeat: "3", failOnCall: 2 });

    expect(result.status).toBe(1);
    expect(result.results?.[0]).toBe("run\tresult\tseconds\texit");
    expect(resultColumn(result.results ?? [])).toEqual([
      "pass",
      "fail",
      "pass",
    ]);
    expect(result.stdout).toContain("2/3");
    expect(result.videos).toEqual(Array<string>(3).fill("started\nfinished"));
    expect(
      (result.calls ?? []).filter((call) => call.startsWith("sigint ")),
    ).toEqual([
      sigintCall(result, 1),
      sigintCall(result, 2),
      sigintCall(result, 3),
    ]);
  });

  it("records an install failure and skips Maestro and the recording", () => {
    const result = runFlows({ repeat: "2", installCode: 5 });

    expect(result.status).toBe(1);
    expect(result.results).toEqual([
      "run\tresult\tseconds\texit",
      "1\tfail\t0\t5",
      "2\tfail\t0\t5",
    ]);
    expect(result.calls).toEqual([
      ...setupCalls,
      uninstallCall(),
      installCall(result),
      uninstallCall(),
      installCall(result),
    ]);
    expect(result.videos).toEqual([null, null]);
  });

  it("kills a recorder that ignores SIGINT and keeps going", () => {
    const result = runFlows({ repeat: "1", recorderIgnoresSigint: true });

    // The stuck recorder cost the video, not the iteration result.
    expect(result.status).toBe(0);
    expect(resultColumn(result.results ?? [])).toEqual(["pass"]);
    expect(result.videos).toEqual(["started"]);
    expect(result.stderr).toContain("recorder");
  });
});

describe("run-flows-ios.sh driver start timeout", () => {
  it("gives the Maestro driver ten minutes to start", () => {
    const result = runFlows({ repeat: "2" });

    expect(result.driverTimeouts).toEqual(["600000", "600000"]);
  });

  it("keeps a driver start limit set by the caller", () => {
    const result = runFlows({ repeat: "1", driverTimeout: "300000" });

    expect(result.driverTimeouts).toEqual(["300000"]);
  });
});
