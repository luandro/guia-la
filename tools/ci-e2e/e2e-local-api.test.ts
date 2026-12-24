// The web E2E config's local-API run (M2): PLAYWRIGHT_LOCAL_API=1 runs the
// boats spec against the real API Worker, with video and screenshots.
//
// Failure classes: (1) the default run (pnpm e2e, which has no API) picks up
// the boats spec, so the default gate goes red; (2) the local-API run skips
// it, so a green run proves nothing: a name that matches no file, or a spec
// Playwright cannot load ("No tests found"); (3) video or screenshots are
// off for that run, or on for the default projects; (4) the local-API run
// starts the plain static server (no --local-api), reuses a stale server,
// waits on a page that answers before the API runs, or shares the default
// port.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const root = join(import.meta.dirname, "..", "..");
/**
 * Loading the config loads Playwright's library: 10 s and more on a loaded
 * machine, past the default 20 s.
 */
vi.setConfig({ testTimeout: 240_000 });
const E2E = "apps/app/e2e/";
const BOATS_SPEC = E2E + "transport-local-api.spec.ts";
/** The specs of the default run, and the project each one runs in. */
const DEFAULT_SPECS = [
  { file: E2E + "journeys.spec.ts", project: "chromium" },
  { file: E2E + "backend-down.spec.ts", project: "chromium" },
  { file: E2E + "no-js.spec.ts", project: "chromium-no-js" },
];

interface Project {
  name: string;
  testMatch?: RegExp | string | (RegExp | string)[];
  testIgnore?: RegExp | string | (RegExp | string)[];
  use: Record<string, unknown>;
}
interface WebServer {
  command: string;
  url?: string;
  reuseExistingServer?: boolean;
  timeout?: number;
  gracefulShutdown?: { signal: string; timeout: number };
}
interface Config {
  projects: Project[];
  webServer: WebServer | WebServer[];
}

const list = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/** Whether one testMatch/testIgnore pattern selects `file` (the config uses regular expressions). */
const selects = (pattern: RegExp | string | undefined, file: string) =>
  pattern instanceof RegExp ? pattern.test(file) : false;

/** True when the project runs `file`: a testMatch selects it and no testIgnore does. */
function runsIn(project: Project, file: string): boolean {
  const match = list(project.testMatch);
  const ignored = list(project.testIgnore).some((p) => selects(p, file));
  return (
    !ignored && (match.length === 0 || match.some((p) => selects(p, file)))
  );
}

/** The config as a run loads it: the mode is read from the environment. */
async function load(mode: "default" | "local-api"): Promise<Config> {
  vi.stubEnv("PLAYWRIGHT_LOCAL_API", mode === "local-api" ? "1" : "");
  // A distinct module id per mode: the environment is read as it loads.
  // TypeScript cannot resolve a module id with a query; Vite can.
  let loaded: { default?: unknown };
  if (mode === "local-api") {
    // @ts-expect-error a Vite module id, not a path TypeScript resolves
    loaded = await import("../../../playwright.e2e.config.ts?run=local-api");
  } else {
    // @ts-expect-error a Vite module id, not a path TypeScript resolves
    loaded = await import("../../../playwright.e2e.config.ts?run=default");
  }
  return loaded.default as Config;
}

/** The one web server a config starts. */
function webServer(config: Config): WebServer {
  const [server, ...more] = list(config.webServer);
  expect(more).toEqual([]);
  expect(server, "the config names a web server").toBeDefined();
  if (server === undefined) throw new Error("no web server in the config");
  return server;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the default E2E run (no local API)", () => {
  it("keeps its two projects, with every existing spec where it ran", async () => {
    const config = await load("default");
    expect(config.projects.map((p) => p.name)).toEqual([
      "chromium",
      "chromium-no-js",
    ]);
    for (const { file, project } of DEFAULT_SPECS) {
      expect(existsSync(join(root, file)), file).toBe(true);
      expect(
        config.projects.filter((p) => runsIn(p, file)).map((p) => p.name),
        file,
      ).toEqual([project]);
    }
  });

  it("does not run the boats spec, and turns on neither video nor screenshots", async () => {
    const config = await load("default");
    expect(config.projects.filter((p) => runsIn(p, BOATS_SPEC))).toEqual([]);
    for (const project of config.projects) {
      expect(project.use.video, project.name).toBeUndefined();
      expect(project.use.screenshot, project.name).toBeUndefined();
    }
  });

  it("starts the plain static server once, on the default port", async () => {
    const server = webServer(await load("default"));
    expect(server.gracefulShutdown).toBeUndefined();
    expect(server.command).not.toContain("--local-api");
    expect(server.url).toBe("http://127.0.0.1:6107/index.html");
    expect(server.reuseExistingServer).toBe(false);
  });
});

describe("the local-API E2E run (PLAYWRIGHT_LOCAL_API=1)", () => {
  it("runs the boats spec, and nothing else, in one project", async () => {
    const config = await load("local-api");
    expect(config.projects.map((p) => p.name)).toEqual(["local-api"]);
    // A name that matches no file would be a green run with nothing in it.
    expect(existsSync(join(root, BOATS_SPEC)), BOATS_SPEC).toBe(true);
    expect(runsIn(config.projects[0] as Project, BOATS_SPEC)).toBe(true);
    for (const { file } of DEFAULT_SPECS) {
      expect(
        config.projects.filter((p) => runsIn(p, file)).map((p) => p.name),
        file,
      ).toEqual([]);
    }
  });

  it("records that project, and it alone: video and screenshots on", async () => {
    const config = await load("local-api");
    expect(config.projects[0]?.use).toMatchObject({
      browserName: "chromium",
      video: "on",
      screenshot: "on",
    });
  });

  it("starts the server with the API, never a stale one, and waits for the API", async () => {
    const server = webServer(await load("local-api"));
    expect(server.gracefulShutdown).toEqual({
      signal: "SIGTERM",
      timeout: 30_000,
    });
    expect(server.command).toContain("--local-api");
    expect(server.reuseExistingServer).toBe(false);
    // Its own port: the default run's server is never met.
    expect(server.command).not.toContain("6107");
    // Readiness is the control route: a page of the export answers before
    // the API child runs.
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/__e2e\/local-api$/);
    // Booting workerd and seeding it is slow on a loaded machine.
    expect(server.timeout ?? 0).toBeGreaterThanOrEqual(120_000);
  });
});

/**
 * What `playwright test --list` prints: the config and every spec as
 * Playwright itself loads them. No server starts.
 */
function listing(env: Record<string, string>) {
  const cli = createRequire(join(root, "package.json")).resolve(
    "@playwright/test/cli",
  );
  return spawnSync(
    process.execPath,
    [
      cli,
      "test",
      "-c",
      "playwright.e2e.config.ts",
      "--list",
      "--reporter=list",
    ],
    { cwd: root, env: { ...process.env, ...env }, encoding: "utf8" },
  );
}

describe("what Playwright itself lists", () => {
  it("lists the boats spec, and only it, in the local-API run", () => {
    const run = listing({ PLAYWRIGHT_LOCAL_API: "1" });
    // A spec Playwright cannot load ends as "No tests found", exit 1.
    expect(run.status, run.stderr).toBe(0);
    const tests = run.stdout
      .split("\n")
      .filter((line) => line.includes("] › "));
    expect(tests.length, run.stdout).toBeGreaterThan(0);
    for (const line of tests) {
      expect(line.trim()).toMatch(
        /^\[local-api\] › transport-local-api\.spec\.ts:\d+:\d+ › /,
      );
    }
  });

  it("lists the default run's specs, and no boats spec, without the variable", () => {
    const run = listing({ PLAYWRIGHT_LOCAL_API: "" });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).not.toContain("transport-local-api");
    for (const { file, project } of DEFAULT_SPECS) {
      expect(run.stdout).toContain(`[${project}] › ${file.slice(E2E.length)}`);
    }
  });
});
