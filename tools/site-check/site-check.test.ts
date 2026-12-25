import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

import { checkSite, siteProblems } from "./site-check.mjs";

const LIST = "/pt-BR/places";
const PLACE = "/pt-BR/places/praia";
const API = "/v1/destinations/cotijuba/places?limit=1";

let answers: Record<string, [status: number, body: string]>;
let asked = 0;
let server: Server;
let origin: string;

beforeEach(async () => {
  asked = 0;
  answers = {
    [LIST]: [200, `<h1>Lugares</h1><a href="${PLACE}">Praia</a>`],
    [PLACE]: [200, "<h1>Praia</h1>"],
    [API]: [200, JSON.stringify({ data: [{ slug: "praia" }] })],
  };
  server = createServer((request, response) => {
    asked += 1;
    const [status, body] = answers[request.url ?? ""] ?? [404, "nothing here"];
    response.writeHead(status).end(body);
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise((resolve) => server.close(resolve)));

describe("siteProblems", () => {
  it("finds nothing wrong with a working guide", async () => {
    expect(await siteProblems(origin)).toEqual([]);
  });

  it("reports a site that doesn't answer", async () => {
    await new Promise((resolve) => server.close(resolve));
    const problems = await siteProblems(origin);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("ECONNREFUSED");
  });

  it.each<[string, Partial<typeof answers>, string]>([
    [
      "another site at the address",
      { [LIST]: [200, "<h1>This domain is parked</h1>"] },
      "isn't the guide's list of places",
    ],
    [
      "the not-found screen where a place should be",
      { [PLACE]: [200, "<h1>Página não encontrada</h1>"] },
      "doesn't show that place",
    ],
    [
      "an API that names nothing",
      { [API]: [200, '{"data":[{}]}'] },
      "no place",
    ],
    ["a place that is gone", { [PLACE]: [404, ""] }, "answered 404"],
    ["a failing API", { [API]: [500, "{}"] }, "answered 500"],
    ["an API with no places", { [API]: [200, '{"data":[]}'] }, "no place"],
    ["a page where the API should be", { [API]: [200, "<p>"] }, "no place"],
  ])("reports %s", async (_, change, message) => {
    Object.assign(answers, change);
    const problems = await siteProblems(origin);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(message);
  });
});

it("names the address that stops halfway", async () => {
  const half = createServer((_, response) => {
    response.writeHead(200, { "content-length": "100" });
    response.write("half");
    setTimeout(() => response.destroy(), 20);
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => half.once("listening", resolve));
  const { port } = half.address() as AddressInfo;
  const problems = await siteProblems(`http://127.0.0.1:${port}`);
  half.close();
  expect(problems.map((problem) => problem.split(":")[0])).toEqual([LIST, API]);
});

describe("checkSite", () => {
  it("forgives a moment's trouble, not a lasting one", async () => {
    const good = answers[API];
    answers[API] = [503, ""];
    setTimeout(() => {
      if (good) answers[API] = good;
    }, 50);
    expect(await checkSite(origin, { tries: 3, pauseMs: 200 })).toEqual([]);

    answers[API] = [503, ""];
    asked = 0;
    expect(await checkSite(origin, { tries: 3, pauseMs: 1 })).toHaveLength(1);
    expect(asked).toBe(9);
  });
});

describe("the command", () => {
  const run = (...args: string[]) =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(process.execPath, [
        join(import.meta.dirname, "site-check.mjs"),
        ...args,
      ]);
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("close", (code) => resolve({ code, output }));
    });

  it("passes for a site that is up, and asks for an address", async () => {
    expect(await run(origin)).toEqual({ code: 0, output: `${origin} is up\n` });
    expect((await run()).code).toBe(2);
  });
});

describe("site-check.yml", () => {
  it("only reads, holds no secret and checks the live address", () => {
    const text = readFileSync(
      join(import.meta.dirname, "site-check.yml"),
      "utf8",
    );
    const { on, permissions, jobs } = parse(text);
    expect(Object.keys(on)).toEqual(["schedule", "workflow_dispatch"]);
    expect(permissions).toEqual({});
    expect(jobs.site.permissions).toEqual({ contents: "read" });
    expect(text).not.toContain("secrets.");
    expect(jobs.site.steps.at(-1).run).toBe(
      "node tools/site-check/site-check.mjs https://cotiju.app",
    );
  });
});
