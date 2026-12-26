// The local API command (tools/local-api/local-api.ts), run the way the web
// E2E server and a developer run it: a child Node process, started with the
// repository's TypeScript resolve hook.
//
// Failure classes: (1) the command never becomes ready, or its stdout holds
// anything but the one ready line a supervisor waits for; (2) a public read
// answers something a visitor cannot use on the day of the run (boats or
// tides out of date, a place or service missing or unlabelled); (3) SIGTERM
// leaves the port or the temp state directory behind; (4) a bad argument or
// a taken port still ends in a ready line.
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  boatProvenanceResponseSchema,
  boatRouteResponseSchema,
  boatScheduleListResponseSchema,
  buildResponseSchema,
  destinationResponseSchema,
  errorEnvelopeSchema,
  localServiceListResponseSchema,
  localServiceResponseSchema,
  placeListResponseSchema,
  tideResponseSchema,
} from "../../packages/contracts/src/index.ts";
import {
  belemDateKey,
  BELEM_TIME_ZONE,
} from "../../packages/testing/src/belem.ts";
import { LABEL, SYNTHETIC_ROUTES } from "./synthetic-seed.ts";

const root = join(import.meta.dirname, "../..");
const HOOK = join(root, "tools/d1-parity/ts-resolve.mjs");
const COMMAND = join(root, "tools/local-api/local-api.ts");
/** The one line the command prints on stdout once it listens. */
const READY = /^local-api: listening on (http:\/\/\S+)$/m;
/** Prefix of the temp state directory the command creates at each start. */
const STATE_PREFIX = "local-api-";
/** This suite's own temp root: other suites share the system temp folder. */
const tempRoot = mkdtempSync(join(tmpdir(), "local-api-test-"));

/** Long: a start bundles the Worker and boots workerd (100 s and more on a loaded machine). */
const START_TIMEOUT_MS = 600_000;

/** Every test of this file talks to a workerd that a loaded machine boots slowly. */
vi.setConfig({ testTimeout: 300_000, hookTimeout: START_TIMEOUT_MS + 30_000 });

interface Exit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

interface Command {
  child: ChildProcess;
  stdout: () => string;
  stderr: () => string;
  exited: Promise<Exit>;
}

function start(args: string[]): Command {
  const child = spawn(process.execPath, ["--import", HOOK, COMMAND, ...args], {
    cwd: root,
    // The child's temp state directories land under this suite's own root.
    env: { ...process.env, TMPDIR: tempRoot },
    stdio: ["ignore", "pipe", "pipe"],
  });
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
  return {
    child,
    stdout: () => out,
    stderr: () => err,
    exited: new Promise((resolve) =>
      child.once("exit", (code, signal) => resolve({ code, signal })),
    ),
  };
}

const alive = (command: Command) =>
  command.child.exitCode === null && command.child.signalCode === null;

const tail = (text: string) => text.slice(-1500);

/** The address of the ready line; a rejection names why there is none. */
function ready(command: Command, timeoutMs: number): Promise<URL> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const fail = (why: string) =>
      reject(
        new Error(
          why +
            "\n--- stdout ---\n" +
            command.stdout() +
            "\n--- stderr (tail) ---\n" +
            tail(command.stderr()),
        ),
      );
    const poll = () => {
      const address = READY.exec(command.stdout())?.[1];
      if (address !== undefined) {
        resolve(new URL(address));
        return;
      }
      if (!alive(command)) {
        void command.exited.then(({ code, signal }) =>
          fail(`the command exited (${code ?? signal}) before it was ready`),
        );
        return;
      }
      if (Date.now() - started > timeoutMs) {
        command.child.kill("SIGKILL");
        fail("the command did not print its ready line in time");
        return;
      }
      setTimeout(poll, 200);
    };
    poll();
  });
}

/** SIGTERM the command and resolve with how it ended. */
async function stop(command: Command): Promise<Exit> {
  if (alive(command)) command.child.kill("SIGTERM");
  return Promise.race([
    command.exited,
    new Promise<Exit>((resolve) =>
      setTimeout(() => {
        command.child.kill("SIGKILL");
        resolve({ code: null, signal: "SIGKILL" });
      }, 60_000),
    ),
  ]);
}

/** Pick a port that is free right now. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

/** This suite's temp state directories that exist right now. */
const stateDirectories = () =>
  readdirSync(tempRoot).filter((name) => name.startsWith(STATE_PREFIX));

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

const base = "/v1/destinations/cotijuba";

describe("the local API command", () => {
  let command: Command | undefined;
  let origin = "";
  let directoriesBefore: string[] = [];

  const get = async (
    path: string,
  ): Promise<{ status: number; body: unknown }> => {
    const response = await fetch(origin + path);
    return { status: response.status, body: await response.json() };
  };
  /** The Belem date around a read: a run that crosses midnight stays valid. */
  async function readToday(path: string) {
    const before = belemDateKey(new Date());
    const result = await get(path);
    return { ...result, dates: [before, belemDateKey(new Date())] };
  }

  beforeAll(async () => {
    directoriesBefore = stateDirectories();
    // No --host: the default is the loopback.
    const port = await freePort();
    command = start(["--port", String(port)]);
    const address = await ready(command, START_TIMEOUT_MS);
    origin = address.origin;
  });

  afterAll(async () => {
    if (command !== undefined) await stop(command);
  });

  it("prints one ready line, with its address on the default host", () => {
    const address = READY.exec(command?.stdout() ?? "")?.[1];
    expect(address).toBeDefined();
    expect(new URL(address ?? "http://invalid").hostname).toBe("127.0.0.1");
    // Nothing else has reached stdout so far.
    expect(command?.stdout().trim().split("\n")).toEqual([
      `local-api: listening on ${address}`,
    ]);
  });

  it("answers the build info and the synthetic destination", async () => {
    const build = await get("/v1/meta/build");
    expect(build.status).toBe(200);
    buildResponseSchema.parse(build.body);

    const destination = await readToday(base);
    expect(destination.status).toBe(200);
    const data = destinationResponseSchema.parse(destination.body).data;
    expect(data.name).toBe("Synthetic Cotijuba");
    expect(data.timezone).toBe(BELEM_TIME_ZONE);
    expect(data.default_locale).toBe("pt-BR");
  });

  it("answers boats valid now: a departure or the next service date, both ways, a week each", async () => {
    const next = await readToday(base + "/boats/next?provenance=1&limit=20");
    expect(next.status).toBe(200);
    const envelope = boatProvenanceResponseSchema.parse(next.body);
    const boats = envelope.data;
    expect(boats.data_available).toBe(true);
    if (!boats.data_available) return;
    expect(boats.timezone).toBe(BELEM_TIME_ZONE);
    expect(next.dates).toContain(boats.local_date);
    const generatedAt = Date.parse(envelope.meta.generated_at);
    const [first] = boats.departures;
    if (first === undefined) {
      // No boat is left today: the answer names the next day of service.
      const nextDay = boats.next_service_date;
      expect(nextDay).not.toBeNull();
      if (nextDay !== null) expect(nextDay > boats.local_date).toBe(true);
    } else {
      // What the server sends is still ahead when it is generated.
      expect(Date.parse(first.departs_at)).toBeGreaterThanOrEqual(generatedAt);
      if (first.day === "today")
        expect(first.local_date).toBe(boats.local_date);
      expect(first.route_from.startsWith(LABEL)).toBe(true);
      expect(first.route_to.startsWith(LABEL)).toBe(true);
      // The provenance the card shows: a labelled source and a past check.
      expect(first.source.startsWith(LABEL)).toBe(true);
      expect(Date.parse(first.checked_at)).toBeLessThanOrEqual(generatedAt);
    }

    const listed = await readToday(base + "/boats/schedules");
    expect(listed.status).toBe(200);
    const schedules = boatScheduleListResponseSchema.parse(listed.body).data;
    expect(schedules.data_available).toBe(true);
    if (!schedules.data_available) return;
    const directed = schedules.routes
      .map((r) => `${r.route_from} > ${r.route_to}`)
      .sort();
    expect(directed).toEqual(
      SYNTHETIC_ROUTES.map((r) => `${r.from} > ${r.to}`).sort(),
    );
    for (const route of schedules.routes) {
      expect(route.schedules.length).toBeGreaterThan(0);
      for (const schedule of route.schedules) {
        expect(schedule.validity).toBe("current");
        expect(schedule.source.startsWith(LABEL)).toBe(true);
      }
      const detail = await readToday(base + "/boats/routes/" + route.route_id);
      expect(detail.status).toBe(200);
      const week = boatRouteResponseSchema.parse(detail.body).data;
      expect(week.data_available).toBe(true);
      if (!week.data_available) continue;
      expect(week.days).toHaveLength(7);
      // The day of this request: midnight may pass after the list was read.
      expect(detail.dates).toContain(week.days[0]?.local_date);
      expect(week.days[0]?.departures.length).toBeGreaterThan(0);
    }
  });

  it("answers a tide series that covers today in America/Belem", async () => {
    const tides = await readToday(base + "/tides");
    expect(tides.status).toBe(200);
    const data = tideResponseSchema.parse(tides.body).data;
    expect(data.data_available).toBe(true);
    if (!data.data_available) return;
    expect(data.timezone).toBe(BELEM_TIME_ZONE);
    expect(tides.dates).toContain(data.local_date);
    const now = Date.now();
    expect(Date.parse(data.series.valid_from)).toBeLessThanOrEqual(now);
    expect(Date.parse(data.series.valid_until)).toBeGreaterThan(now);
    expect(Date.parse(data.series.fetched_at)).toBeLessThanOrEqual(now);
    expect(data.points.length).toBeGreaterThan(0);
    for (const point of data.points) {
      expect(point.local_time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
    }
    expect(data.source.startsWith(LABEL)).toBe(true);
    expect(data.station_id.startsWith(LABEL)).toBe(true);
  });

  it("answers labelled places and moto-taxi services, in the asked locale", async () => {
    const places = await get(base + "/places?locale=en");
    expect(places.status).toBe(200);
    const listed = placeListResponseSchema.parse(places.body).data;
    expect(listed.length).toBeGreaterThanOrEqual(4);
    for (const place of listed) {
      expect(place.name.value.startsWith(LABEL)).toBe(true);
      expect(place.name.locale).toBe("en");
      expect(place.name.fallback).toBe(false);
      expect(place.source.startsWith(LABEL)).toBe(true);
    }

    const services = await get(base + "/services?locale=pt-BR");
    expect(services.status).toBe(200);
    const directory = localServiceListResponseSchema.parse(services.body).data;
    expect(directory.length).toBeGreaterThanOrEqual(2);
    for (const service of directory) {
      expect(service.name.value.startsWith(LABEL)).toBe(true);
      expect(service.name.locale).toBe("pt-BR");
      // The kind of service is the category of the place it is linked to.
      expect(service.category_id).toBe("moto-taxi");
    }
    expect(
      directory.filter((service) => service.contact?.phone != null).length,
    ).toBeGreaterThanOrEqual(1);

    // A supported locale without text falls back on the destination's own.
    const first = directory[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    const one = await get(base + "/services/" + first.slug + "?locale=de");
    expect(one.status).toBe(200);
    const single = localServiceResponseSchema.parse(one.body).data;
    expect(single.name.fallback).toBe(true);
    expect(single.name.locale).toBe("pt-BR");
  });

  it("keeps the admin routes closed: the Access bindings stay dummy", async () => {
    const whoami = await get("/v1/admin/destinations/cotijuba/whoami");
    expect(whoami.status).toBe(401);
    expect(errorEnvelopeSchema.parse(whoami.body).error.code).toBe(
      "unauthorized",
    );
  });

  it("stops cleanly on SIGTERM: exit code 0, the port closed, no state directory left", async () => {
    expect(command).toBeDefined();
    if (command === undefined) return;
    // After every read above: stdout is still exactly the one ready line.
    const exit = await stop(command);
    expect(exit).toEqual({ code: 0, signal: null });
    expect(command.stdout().trim().split("\n")).toEqual([
      READY.exec(command.stdout())?.[0],
    ]);
    await expect(fetch(origin + "/v1/meta/build")).rejects.toThrow();
    expect(stateDirectories()).toEqual(directoriesBefore);
  });
});

describe("the local API command, signalled twice", () => {
  it("finishes its clean-up: a stop can signal the whole process group", async () => {
    const before = stateDirectories();
    const command = start(["--port", "0"]);
    try {
      await ready(command, START_TIMEOUT_MS);
      expect(stateDirectories().length).toBe(before.length + 1);
      command.child.kill("SIGTERM");
      // Apart, or the system delivers the two as one.
      await new Promise((resolve) => setTimeout(resolve, 5));
      command.child.kill("SIGTERM");
      expect(await command.exited).toEqual({ code: 0, signal: null });
      expect(stateDirectories()).toEqual(before);
    } finally {
      await stop(command);
    }
  });
});

describe("the local API command with --no-tides", () => {
  it("answers no tide series, as before a table is licensed, and keeps the boats", async () => {
    const command = start(["--port", "0", "--no-tides"]);
    try {
      const { origin } = await ready(command, START_TIMEOUT_MS);
      const tides = await (await fetch(`${origin}${base}/tides`)).json();
      expect(tideResponseSchema.parse(tides).data).toMatchObject({
        data_available: false,
        reason: "no_series",
        last_good_fetch_at: null,
      });
      const boats = await (await fetch(`${origin}${base}/boats/next`)).json();
      expect(boats).toMatchObject({ data: { data_available: true } });
    } finally {
      await stop(command);
    }
  });
});

describe("the local API command's arguments", () => {
  it("refuses a port that is not a number and prints no ready line", async () => {
    const command = start(["--port", "abc"]);
    const exit = await Promise.race([
      command.exited,
      new Promise<Exit>((resolve) =>
        setTimeout(() => {
          command.child.kill("SIGKILL");
          resolve({ code: null, signal: "SIGKILL" });
        }, 60_000),
      ),
    ]);
    expect(exit.signal).toBeNull();
    expect(exit.code).not.toBe(0);
    expect(READY.test(command.stdout())).toBe(false);
    expect(command.stderr()).toMatch(/--port/);
  });

  it("exits with an error and no ready line when the port is taken", async () => {
    const port = await freePort();
    const blocker: Server = createServer();
    await new Promise<void>((resolve) =>
      blocker.listen(port, "127.0.0.1", resolve),
    );
    try {
      const command = start(["--host", "127.0.0.1", "--port", String(port)]);
      const exit = await Promise.race([
        command.exited,
        new Promise<Exit>((resolve) =>
          setTimeout(() => {
            command.child.kill("SIGKILL");
            resolve({ code: null, signal: "SIGKILL" });
          }, START_TIMEOUT_MS),
        ),
      ]);
      expect(exit).toEqual({ code: 1, signal: null });
      expect(READY.test(command.stdout())).toBe(false);
      expect(command.stdout()).toBe("");
      expect(command.stderr()).toMatch(/already in use/i);
    } finally {
      await new Promise<void>((resolve, reject) =>
        blocker.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
