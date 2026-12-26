import { openFreeMapLiberty } from "@guia-la/map";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { readSavedCopy, saveForOffline } from "./save-offline";

/**
 * Failure class served: a half-finished save that tells the visitor the map
 * is on the phone, and a save that ignores the tile provider's limits.
 */
const HOST = "https://tiles.openfreemap.org";
const bounds = { west: -48.62, south: -1.31, east: -48.47, north: -1.19 };

class FakeCache {
  entries = new Map<string, Response>();
  async match(url: string) {
    return this.entries.get(url)?.clone();
  }
  async put(url: string, response: Response) {
    this.entries.set(url, response);
  }
  async delete(url: string) {
    return this.entries.delete(url);
  }
  async keys() {
    return [...this.entries.keys()].map((url) => ({ url }));
  }
}

let stores: Map<string, FakeCache>;
let version: string;
let broken: RegExp | null;
let absent: RegExp | null;
let tileSize: number;
let running: number;
let most: number;
let asked: string[];
let checked: string[];
let register: () => Promise<unknown>;
const map = () => stores.get("guia-map-v1")!;

async function answer(url: string, init?: RequestInit): Promise<Response> {
  asked.push(url);
  if (init?.cache === "no-cache") checked.push(url);
  // A refusal comes back sooner than a tile does.
  if (broken?.test(url)) return new Response("busy", { status: 503 });
  running += 1;
  most = Math.max(most, running);
  await new Promise((resolve) => setImmediate(resolve));
  running -= 1;
  if (absent?.test(url)) return new Response("none", { status: 404 });
  if (url === "/offline.json") {
    return Response.json({
      map: ["/map/a.mjs"],
      photos: ["/photos/a.webp"],
      photoVersions: { "/photos/a.webp": "a1" },
    });
  }
  if (url === openFreeMapLiberty.styleUrl) {
    return Response.json({
      glyphs: `${HOST}/fonts/{fontstack}/{range}.pbf`,
      sources: { planet: { url: `${HOST}/planet` } },
      layers: [{ layout: { "text-font": ["Noto Sans Regular"] } }],
    });
  }
  if (url === `${HOST}/planet`) {
    return Response.json({
      tiles: [`${HOST}/planet/${version}/{z}/{x}/{y}.pbf`],
      maxzoom: 14,
    });
  }
  return new Response(new Uint8Array(tileSize));
}

beforeEach(() => {
  stores = new Map();
  version = "v1";
  broken = null;
  absent = null;
  tileSize = 10;
  running = 0;
  most = 0;
  asked = [];
  checked = [];
  register = async () => ({});
  vi.stubGlobal("caches", {
    open: async (name: string) => {
      const store = stores.get(name) ?? new FakeCache();
      stores.set(name, store);
      return store;
    },
  });
  vi.stubGlobal("fetch", answer);
  vi.stubGlobal("navigator", {
    serviceWorker: {
      register: () => register(),
      ready: Promise.resolve({
        active: {
          postMessage: (_message: unknown, [port]: MessagePort[]) =>
            port!.postMessage({ ok: true }),
        },
      }),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const save = (onProgress: (done: number) => void = () => {}) =>
  saveForOffline({ locale: "pt-BR", bounds, onProgress });

it("saves the map, its fonts and the photos, and says when", async () => {
  const progress: number[] = [];
  const copy = await save((done) => progress.push(done));
  expect(await readSavedCopy()).toEqual(copy);
  expect(Date.parse(copy.at)).not.toBeNaN();
  expect(progress.at(-1)).toBe(1);
  expect(progress).toEqual([...progress].sort((a, b) => a - b));
  const saved = [...map().entries.keys()];
  expect(saved).toContain("/map/a.mjs");
  expect(saved).toContain(openFreeMapLiberty.styleUrl);
  expect(saved).toContain(`${HOST}/planet/v1/14/5982/8248.pbf`);
  expect(saved).toContain(`${HOST}/fonts/Noto%20Sans%20Regular/0-255.pbf`);
  expect([...stores.get("guia-photos-v1")!.entries.keys()]).toEqual([
    "/photos/a.webp",
  ]);
  const photo = await stores.get("guia-photos-v1")!.match("/photos/a.webp");
  expect(photo!.headers.get("X-Guia-Photo")).toBe("a1");
});

it("keeps to four downloads at a time", async () => {
  await save();
  expect(most).toBe(4);
});

it("does not call a stopped save finished, and resumes it", async () => {
  broken = /\/14\/5985\//;
  await expect(save()).rejects.toThrow(/503/);
  expect(await readSavedCopy()).toBeNull();
  const kept = map().entries.size;
  expect(kept).toBeGreaterThan(10);

  broken = null;
  asked = [];
  await save();
  expect(await readSavedCopy()).not.toBeNull();
  const tiles = asked.filter((url) => url.endsWith(".pbf"));
  expect(tiles.length).toBeLessThan(map().entries.size - kept + 5);
});

it("checks that a photo is the current one, and only the photos", async () => {
  await save();
  expect(checked).toEqual(["/photos/a.webp"]);
});

it("carries on without a file the provider does not have", async () => {
  absent = /8192-8447/;
  await save();
  expect(await readSavedCopy()).not.toBeNull();
  expect([...map().entries.keys()].join()).not.toContain("8192-8447");
});

it("does not call the map saved without the guide's own map code", async () => {
  absent = /^\/map\//;
  await expect(save()).rejects.toThrow("/map/a.mjs");
  expect(await readSavedCopy()).toBeNull();
});

it("replaces an older map version instead of keeping both", async () => {
  await save();
  version = "v2";
  await save();
  const saved = [...map().entries.keys()].join();
  expect(saved).toContain("/planet/v2/14/5982/8248.pbf");
  expect(saved).not.toContain("/planet/v1/");
});

it("stops at the provider's size limit", async () => {
  tileSize = 2 * 1024 * 1024;
  await expect(save()).rejects.toThrow(/size limit/);
  expect(await readSavedCopy()).toBeNull();
});

it("counts what an earlier try left toward the size limit", async () => {
  tileSize = 2 * 1024 * 1024;
  await expect(save()).rejects.toThrow(/size limit/);
  // Each new try starts with more on the phone, so none may ever finish.
  for (let tries = 0; tries < 8; tries += 1) {
    await expect(save()).rejects.toThrow(/size limit/);
  }
  expect(await readSavedCopy()).toBeNull();
});

it("keeps the saved map working when a newer one stops halfway", async () => {
  await save();
  version = "v2";
  broken = /\/14\/5985\//;
  await expect(save()).rejects.toThrow(/503/);
  const list = await map().match(`${HOST}/planet`);
  expect(JSON.stringify(await list!.json())).toContain("/planet/v1/");
  expect([...map().entries.keys()].join()).toContain("/planet/v1/14/");
});

it("says nothing more about progress once it has failed", async () => {
  broken = /\/14\/5985\//;
  let failed = false;
  const late: number[] = [];
  await save((done) => {
    if (failed) late.push(done);
  }).catch(() => (failed = true));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(failed).toBe(true);
  expect(late).toEqual([]);
});

it("fails at once on a site without the offline worker", async () => {
  register = async () => Promise.reject(new Error("no /sw.js"));
  vi.stubGlobal("navigator", {
    serviceWorker: { register: () => register(), ready: new Promise(() => {}) },
  });
  await expect(save()).rejects.toThrow("no /sw.js");
}, 1000);
