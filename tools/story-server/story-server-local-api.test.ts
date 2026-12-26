// story-server.mjs with localApi: the web E2E server starts the real API
// Worker (tools/local-api) as a child, forwards /v1/* to it on the export's
// own origin, and lets a spec stop and start it again.
//
// Failure classes: (1) the default server changes: without the option nothing
// is forwarded, no API is started and no control route exists; (2) the
// browser gets anything but the Worker's own answer (a static file under
// /v1/, a dropped query or locale header); (3) a stopped API is answered
// with a cached or fake body instead of an error the app can retry; (4) the
// API child outlives the server.
import { spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  forwardRequest,
  LOCAL_API_CONTROL,
  originOf,
  startStoryServer,
} from "./story-server.mjs";

/** The options this file passes (story-server.mjs is untyped JavaScript). */
const start = (options: { root: string; localApi?: boolean }) =>
  startStoryServer(options);

/**
 * A start bundles the Worker and boots workerd: slow on a loaded machine, and
 * one test boots it a second time.
 */
vi.setConfig({ testTimeout: 300_000, hookTimeout: 300_000 });

let base: string;
let root: string;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "story-server-local-api-"));
  root = join(base, "dist");
  mkdirSync(join(root, "assets"), { recursive: true });
  mkdirSync(join(root, "v1", "destinations"), { recursive: true });
  writeFileSync(
    join(root, "index.html"),
    "<!doctype html><title>story server</title>",
  );
  writeFileSync(
    join(root, "assets", "theme.css"),
    "body { color: rebeccapurple; }",
  );
  // An exported file under /v1/: the forward must win over it.
  writeFileSync(
    join(root, "v1", "destinations", "cotijuba.html"),
    "STATIC DECOY",
  );
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

describe("startStoryServer without localApi", () => {
  it("serves the export for /v1/* and has no control route", async () => {
    const server = await start({ root });
    try {
      expect(server.localApi).toBeUndefined();
      const decoy = await fetch(`${server.url}/v1/destinations/cotijuba`);
      expect(decoy.status).toBe(200);
      expect(await decoy.text()).toBe("STATIC DECOY");
      const control = await fetch(`${server.url}${LOCAL_API_CONTROL}`, {
        method: "POST",
      });
      expect(control.status).toBe(404);
    } finally {
      await server.close();
    }
  });
});

describe("forwardRequest", () => {
  const listen = (server: Server) =>
    new Promise<URL>((resolve) =>
      server.listen(0, "127.0.0.1", () =>
        resolve(
          new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
        ),
      ),
    );

  it("ends the browser's answer when the API stops in the middle of a body", async () => {
    // Headers and half a body, then the connection is gone: what a browser
    // sees when the API child is stopped while it answers.
    const api = createServer((_req, res) => {
      res.writeHead(200, {
        "content-type": "application/json",
        "content-length": "100",
      });
      res.write('{"data":', () => res.destroy());
    });
    const target = await listen(api);
    const front = createServer((req, res) => forwardRequest(target, req, res));
    const url = await listen(front);
    try {
      const outcome = await Promise.race([
        fetch(new URL("/v1/x", url))
          .then((answer) => answer.text())
          .then(
            () => "complete",
            () => "failed",
          ),
        sleep(3_000).then(() => "still waiting"),
      ]);
      expect(outcome).toBe("failed");
    } finally {
      front.closeAllConnections();
      front.close();
      api.close();
    }
  });

  it("never sends a request on a connection the API may be closing", async () => {
    // workerd closes a connection that was idle for 5 s, without a hint. A
    // request sent on it at that moment is reset, and the visitor's read
    // fails. This API resets every second request of a connection.
    const seen = new WeakSet();
    const api = createServer((req, res) => {
      if (seen.has(req.socket)) return req.socket.destroy();
      seen.add(req.socket);
      res.end("answer");
    });
    const target = await listen(api);
    const front = createServer((req, res) => forwardRequest(target, req, res));
    const url = await listen(front);
    try {
      for (let read = 1; read <= 3; read++) {
        const answer = await fetch(new URL("/v1/x", url));
        expect([answer.status, await answer.text()], `read ${read}`).toEqual([
          200,
          "answer",
        ]);
      }
    } finally {
      front.closeAllConnections();
      front.close();
      api.closeAllConnections();
      api.close();
    }
  });

  it("cancels the API's work when the browser goes away before the answer", async () => {
    // An API that takes the request and never answers it.
    let reached = () => {};
    let dropped = () => {};
    const received = new Promise<void>((resolve) => (reached = resolve));
    const cancelled = new Promise<void>((resolve) => (dropped = resolve));
    const api = createServer((req) => {
      req.socket.once("close", dropped);
      reached();
    });
    const target = await listen(api);
    const front = createServer((req, res) => forwardRequest(target, req, res));
    const url = await listen(front);
    const browser = request(new URL("/v1/x", url));
    browser.on("error", () => {});
    try {
      browser.end();
      await received;
      browser.destroy();
      const outcome = await Promise.race([
        cancelled.then(() => "cancelled"),
        sleep(3_000).then(() => "still working"),
      ]);
      expect(outcome).toBe("cancelled");
    } finally {
      browser.destroy();
      front.closeAllConnections();
      front.close();
      api.closeAllConnections();
      api.close();
    }
  });
});

describe("originOf", () => {
  it("puts an IPv6 address in brackets, so a browser can open it", () => {
    expect(originOf("::1", 6106)).toBe("http://[::1]:6106");
    expect(originOf("127.0.0.1", 6106)).toBe("http://127.0.0.1:6106");
  });
});

describe("startStoryServer cancelled before it listens", () => {
  it("rejects instead of leaving the caller waiting", async () => {
    const cancel = new AbortController();
    const started = startStoryServer({ root, signal: cancel.signal }).then(
      () => "started",
      (error: Error) => error.message,
    );
    cancel.abort();
    const outcome = await Promise.race([
      started,
      sleep(3_000).then(() => "still waiting"),
    ]);
    expect(outcome).toMatch(/cancelled/);
  });
});

describe("startStoryServer with localApi on another address", () => {
  it("refuses to start: the control route stops and starts a process", async () => {
    const outcome = await startStoryServer({
      root,
      host: "0.0.0.0",
      localApi: true,
    }).then(
      async (opened: { close(): Promise<void> }) => {
        await opened.close();
        return "started";
      },
      (error: Error) => error.message,
    );
    expect(outcome).toMatch(/loopback/);
  });
});

describe("startStoryServer with localApi", () => {
  let server: Awaited<ReturnType<typeof startStoryServer>>;

  /** POST an action of the control route ("", "/stop", "/start"). */
  const control = (action = "") =>
    fetch(`${server.url}${LOCAL_API_CONTROL}${action}`, { method: "POST" });
  /** What a GET of the control route reports. */
  const state = async () => {
    const answer = await fetch(`${server.url}${LOCAL_API_CONTROL}`);
    return (await answer.json()) as { state: string; url: string | null };
  };

  beforeAll(async () => {
    server = await start({ root, localApi: true });
  });

  afterAll(async () => {
    await server?.close();
  });

  it("is up, with its API on the loopback", async () => {
    expect(server.localApi).toBeDefined();
    const answer = await fetch(`${server.url}${LOCAL_API_CONTROL}`);
    expect(answer.status).toBe(200);
    const body = (await answer.json()) as { state: string; url: string };
    expect(body.state).toBe("running");
    expect(new URL(body.url).hostname).toBe("127.0.0.1");
    expect(server.localApi.url()).toBe(body.url);
  });

  it("forwards /v1/* to the real Worker on the export's origin, with query and locale headers", async () => {
    const destination = await fetch(`${server.url}/v1/destinations/cotijuba`);
    expect(destination.status).toBe(200);
    expect(destination.headers.get("content-type")).toContain(
      "application/json",
    );
    const body = (await destination.json()) as {
      data: { name: string };
      meta: { source: string };
    };
    expect(body.data.name).toBe("Synthetic Cotijuba");
    expect(body.meta.source).toBe("d1");

    // The query string travels with the request: the seed has five places.
    const limited = await fetch(
      `${server.url}/v1/destinations/cotijuba/places?limit=1`,
    );
    const page = (await limited.json()) as { data: unknown[] };
    expect(page.data).toHaveLength(1);

    // ?locale= wins.
    const asked = await fetch(
      `${server.url}/v1/destinations/cotijuba/services?locale=pt-BR`,
    );
    const services = (await asked.json()) as {
      data: { name: { locale: string } }[];
    };
    expect(services.data.length).toBeGreaterThan(0);
    for (const service of services.data) {
      expect(service.name.locale).toBe("pt-BR");
    }
    // Without it the forwarded Accept-Language picks the locale.
    const negotiated = await fetch(
      `${server.url}/v1/destinations/cotijuba/services`,
      { headers: { "accept-language": "en" } },
    );
    const inEnglish = (await negotiated.json()) as {
      data: { name: { locale: string } }[];
    };
    for (const service of inEnglish.data) {
      expect(service.name.locale).toBe("en");
    }
  });

  it("rejects control requests from other origins and non-loopback hosts", async () => {
    for (const headers of [
      { origin: "https://evil.example" },
      { host: `evil.example:${server.port}` },
      { host: "localhost:1" },
    ]) {
      const status = await new Promise<number | undefined>(
        (resolve, reject) => {
          const req = request(
            server.url,
            { method: "POST", path: `${LOCAL_API_CONTROL}/stop`, headers },
            (res) => {
              res.resume();
              resolve(res.statusCode);
            },
          );
          req.on("error", reject);
          req.end();
        },
      );
      expect(status).toBe(403);
    }
    expect((await state()).state).toBe("running");
  });

  it("rejects unsafe request targets before forwarding", async () => {
    for (const path of [
      "//evil.example/x",
      "/v1/../x",
      "/v1/%2e%2e/x",
      "http://evil.example/v1/x",
    ]) {
      const status = await new Promise<number | undefined>(
        (resolve, reject) => {
          const req = request(server.url, { path }, (res) => {
            res.resume();
            resolve(res.statusCode);
          });
          req.on("error", reject);
          req.end();
        },
      );
      expect(status, path).toBe(400);
    }
  });

  it("still serves the export for everything else", async () => {
    const index = await fetch(server.url);
    expect(index.status).toBe(200);
    expect(await index.text()).toContain("<title>story server</title>");
    const asset = await fetch(`${server.url}/assets/theme.css`);
    expect(asset.headers.get("content-type")).toContain("text/css");
    const missing = await fetch(`${server.url}/en/places/forest`);
    expect(missing.status).toBe(404);
    // The API's own address is not the export's: a direct read still works.
    const direct = await fetch(
      new URL("/v1/meta/build", server.localApi.url() ?? "http://invalid"),
    );
    expect(direct.status).toBe(200);
  });

  it("answers a stopped API with an error the app can retry, never a body", async () => {
    const stopped = await control("/stop");
    expect(stopped.status).toBe(200);
    expect((await state()).state).toBe("stopped");

    const answer = await fetch(`${server.url}/v1/destinations/cotijuba`);
    expect(answer.status).toBe(503);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.text()).not.toContain("Synthetic");

    // The readiness check of the control route says so too.
    expect((await fetch(`${server.url}${LOCAL_API_CONTROL}`)).status).toBe(503);
  });

  it("answers 500 with a fixed text and logs the detail when a start fails", async () => {
    expect((await state()).state).toBe("stopped");
    const logged: unknown[][] = [];
    const spy = vi
      .spyOn(console, "error")
      .mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    const saved = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = "--require /nonexistent-local-api-sabotage.cjs";
    try {
      const failed = await control("/start");
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({
        state: "stopped",
        url: null,
        error: "local API action failed",
      });
      const detail = logged
        .map((args) =>
          args
            .map((arg) => (arg instanceof Error ? arg.message : String(arg)))
            .join(" "),
        )
        .join("\n");
      expect(detail).toContain("before its ready line");
    } finally {
      if (saved === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = saved;
      spy.mockRestore();
    }
  });

  it("a start boots a fresh API, and the forward answers again", async () => {
    expect((await state()).state).toBe("stopped");
    const started = await control("/start");
    expect(started.status).toBe(200);
    const boats = await fetch(
      `${server.url}/v1/destinations/cotijuba/boats/next?provenance=1`,
    );
    expect(boats.status).toBe(200);
    const next = (await boats.json()) as { data: { data_available: boolean } };
    expect(next.data.data_available).toBe(true);
    const after = await state();
    expect(after.state).toBe("running");
    expect(after.url === null ? "" : new URL(after.url).hostname).toBe(
      "127.0.0.1",
    );
  });

  it("a start with tides=none boots an API without a tide series; any other value is refused", async () => {
    const refused = await control("/start?tides=some");
    expect(refused.status).toBe(400);
    expect((await control("/stop")).status).toBe(200);
    expect((await control("/start?tides=none")).status).toBe(200);
    const tides = await fetch(
      `${server.url}/v1/destinations/cotijuba/tides`,
    ).then((answer) => answer.json());
    expect(tides).toMatchObject({
      data: { data_available: false, reason: "no_series" },
    });
    // A plain start brings the full seed back.
    expect((await control("/stop")).status).toBe(200);
    expect((await control("/start")).status).toBe(200);
    const again = await fetch(
      `${server.url}/v1/destinations/cotijuba/tides`,
    ).then((answer) => answer.json());
    expect(again).toMatchObject({ data: { data_available: true } });
  });

  it("refuses other methods and unknown actions on the control route", async () => {
    const getStop = await fetch(`${server.url}${LOCAL_API_CONTROL}/stop`);
    expect(getStop.status).toBe(405);
    const postRoot = await control("");
    expect(postRoot.status).toBe(405);
    const unknown = await control("/restart");
    expect(unknown.status).toBe(404);
  });

  it("a start asked for while the server closes is refused, and leaves no API behind", async () => {
    const other = await start({ root, localApi: true });
    try {
      const closing = other.close();
      await expect(other.localApi.start()).rejects.toThrow(/closing/);
      await closing;
      expect(other.localApi.state()).toBe("stopped");
    } finally {
      await other.localApi.stop();
    }
  });

  it("close() waits for a stop that is still under way", async () => {
    const other = await start({ root, localApi: true });
    const address = other.localApi.url();
    let stopped = false;
    const stopping = other.localApi.stop().then(() => {
      stopped = true;
    });
    try {
      expect(address).not.toBeNull();
      await other.close();
      expect(stopped).toBe(true);
    } finally {
      await stopping;
    }
  });

  it("close() stops the API child with the server", async () => {
    const address = server.localApi.url();
    expect(address).not.toBeNull();
    await server.close();
    if (address !== null) {
      await expect(fetch(new URL("/v1/meta/build", address))).rejects.toThrow();
    }
    await expect(fetch(server.url)).rejects.toThrow();
  });
});

const serverScript = join(import.meta.dirname, "story-server.mjs");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Child pids of a process, from ps: /proc exists only on Linux. */
function childPids(pid: number): number[] {
  const list = spawnSync("ps", ["-A", "-o", "pid=,ppid="], {
    encoding: "utf8",
  });
  if (list.status !== 0) throw new Error(`ps failed: ${list.stderr}`);
  return list.stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter(([, parent]) => parent === pid)
    .map(([child]) => child as number);
}

async function signalWhileStarting(signal: "SIGTERM" | "SIGINT") {
  const child = spawn(
    process.execPath,
    [serverScript, "--root", root, "--port", "0", "--local-api"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let out = "";
  let err = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    out += chunk;
  });
  child.stderr.on("data", (chunk: string) => {
    err += chunk;
  });
  const exited = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve) =>
    child.once("exit", (code, sig) => resolve({ code, signal: sig })),
  );
  const apiPids: number[] = [];
  try {
    const deadline = Date.now() + 60_000;
    while (apiPids.length === 0 && Date.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      if (child.pid !== undefined) apiPids.push(...childPids(child.pid));
      if (apiPids.length === 0) await sleep(10);
    }
    expect(apiPids.length, `no API child seen; stderr: ${err}`).toBeGreaterThan(
      0,
    );
    // No ready line yet: the child was told to stop while still starting.
    expect(out).toBe("");
    child.kill(signal);
    const exit = await exited;
    expect(exit, `stderr: ${err}`).toEqual({ code: 0, signal: null });
    for (const apiPid of apiPids) {
      let alive = true;
      const waitUntil = Date.now() + 10_000;
      while (alive && Date.now() < waitUntil) {
        try {
          process.kill(apiPid, 0);
          await sleep(50);
        } catch {
          alive = false;
        }
      }
      expect(alive, `API child ${apiPid} outlived the server`).toBe(false);
    }
  } finally {
    for (const apiPid of apiPids) {
      try {
        process.kill(apiPid, "SIGKILL");
      } catch {
        // Already gone.
      }
    }
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
  }
}

describe("story-server CLI with localApi", () => {
  it("SIGTERM while the API child is still starting stops it and exits", async () => {
    await signalWhileStarting("SIGTERM");
  });

  it("SIGINT while the API child is still starting stops it and exits", async () => {
    await signalWhileStarting("SIGINT");
  });

  it("a process-group SIGTERM followed by the stop signal leaves no temp state", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "story-server-group-tmp-"));
    const child = spawn(
      process.execPath,
      [serverScript, "--root", root, "--port", "0", "--local-api"],
      {
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
        env: { ...process.env, TMPDIR: tmp },
      },
    );
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      out += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      err += chunk;
    });
    const exited = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve) =>
      child.once("exit", (code, sig) => resolve({ code, signal: sig })),
    );
    try {
      const deadline = Date.now() + 180_000;
      while (
        !out.includes("story-server: listening on ") &&
        Date.now() < deadline
      ) {
        if (child.exitCode !== null || child.signalCode !== null) break;
        await sleep(50);
      }
      expect(out, `no ready line; stderr: ${err}`).toContain(
        "story-server: listening on ",
      );
      process.kill(-(child.pid as number), "SIGTERM");
      await exited;
      const leftover = () => readdirSync(tmp);
      const waitUntil = Date.now() + 20_000;
      while (leftover().length > 0 && Date.now() < waitUntil) await sleep(100);
      expect(leftover()).toEqual([]);
    } finally {
      try {
        process.kill(-(child.pid as number), "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
