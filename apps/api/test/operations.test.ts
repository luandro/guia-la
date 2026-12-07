// Generated-surface guard (07-4d): OPERATIONS, ROUTE_TABLE and the mounted
// router must describe the same endpoints, and every 200 body must satisfy the
// response schema the operation names. Adding a route without an operation
// (or the reverse) fails here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  OPERATIONS,
  boatParamsSchema,
  boatQuerySchema,
  destinationParamsSchema,
  destinationQuerySchema,
  errorEnvelopeSchema,
  listPlacesParamsSchema,
  placeListQuerySchema,
  placeParamsSchema,
  placeQuerySchema,
  tideParamsSchema,
  tideQuerySchema,
} from "@guia-la/contracts";
import { beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { ROUTE_TABLE, mountedRoutes } from "../src/route-table";
import { world } from "./seed.test-helper";
import type { World } from "./seed.test-helper";

const key = (r: { method: string; path: string }) => `${r.method} ${r.path}`;
const unique = (keys: string[]) => [...new Set(keys)].sort();

// Hono lists a sub-app route twice in app.routes; the contract is the SET of
// endpoints. Duplicate rows and duplicate operation keys have their own test.
const operationKeys = () => unique(Object.values(OPERATIONS).map(key));
const routeKeys = () => unique(ROUTE_TABLE.map(key));
const mountedKeys = () => unique(mountedRoutes(createApp()).map(key));

const SAMPLE: Record<string, string> = {
  slug: "cotijuba",
  placeSlug: "praia",
};

/** The world's seeded slugs make every path concrete. */
function concrete(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) => {
    const value = SAMPLE[name];
    if (value === undefined) throw new Error(`no sample value for :${name}`);
    return value;
  });
}

/** A concrete path that names nothing in the seeded world. */
function concreteUnknown(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) => {
    if (name === "slug") return "nowhere";
    if (name === "placeSlug") return "nope";
    throw new Error(`no unknown sample value for :${name}`);
  });
}

function readRoute(file: string): string {
  return readFileSync(
    join(import.meta.dirname, "../src/routes/v1", file),
    "utf8",
  );
}

let w: World;
beforeEach(async () => {
  w = await world();
});

describe("operations", () => {
  it("names exactly the route-table rows and the mounted routes", () => {
    expect(operationKeys()).toEqual(routeKeys());
    expect(operationKeys()).toEqual(mountedKeys());
    expect(operationKeys().length).toBeGreaterThan(0);
  });

  it("uses a unique id and a unique METHOD path per operation", () => {
    const ids = Object.keys(OPERATIONS);
    expect(new Set(ids).size).toBe(ids.length);
    const rawKeys = Object.values(OPERATIONS).map(key);
    expect(new Set(rawKeys).size).toBe(rawKeys.length);
  });

  it("uses the OPERATIONS params and query schemas, not local copies", () => {
    expect(destinationParamsSchema).toBe(OPERATIONS.getDestination.params);
    expect(destinationQuerySchema).toBe(OPERATIONS.getDestination.query);
    expect(listPlacesParamsSchema).toBe(OPERATIONS.listPlaces.params);
    expect(placeListQuerySchema).toBe(OPERATIONS.listPlaces.query);
    expect(placeParamsSchema).toBe(OPERATIONS.getPlace.params);
    expect(placeQuerySchema).toBe(OPERATIONS.getPlace.query);
    expect(boatParamsSchema).toBe(OPERATIONS.getNextBoats.params);
    expect(boatQuerySchema).toBe(OPERATIONS.getNextBoats.query);
    expect(tideParamsSchema).toBe(OPERATIONS.getTides.params);
    expect(tideQuerySchema).toBe(OPERATIONS.getTides.query);

    const routes: [string, string[]][] = [
      ["destinations.ts", ["getDestination"]],
      ["places.ts", ["listPlaces", "getPlace"]],
      ["boats.ts", ["getNextBoats"]],
      ["tides.ts", ["getTides"]],
    ];
    for (const [file, ids] of routes) {
      const text = readRoute(file);
      expect(text, `${file} keeps a local .pick()`).not.toMatch(/\.pick\(/);
      for (const id of ids) {
        expect(text, `${file} ${id} params`).toContain(
          `OPERATIONS.${id}.params`,
        );
        expect(text, `${file} ${id} query`).toContain(`OPERATIONS.${id}.query`);
      }
    }
  });

  it("reaches every documented 400 and 404 with the error envelope", async () => {
    let triggered = 0;
    for (const [id, op] of Object.entries(OPERATIONS)) {
      const path = concreteUnknown(op.path);
      const errors: readonly number[] = op.errors;
      if (errors.includes(400)) {
        const res = await w.get(path + "?__unknown=1");
        const text = await res.text();
        expect(res.status, `${id} 400: ${text}`).toBe(400);
        expect(errors, id).toContain(res.status);
        expect(
          errorEnvelopeSchema.safeParse(JSON.parse(text)).success,
          `${id}: ${text}`,
        ).toBe(true);
        triggered++;
      }
      if (errors.includes(404)) {
        const res = await w.get(path);
        const text = await res.text();
        expect(res.status, `${id} 404: ${text}`).toBe(404);
        expect(errors, id).toContain(res.status);
        expect(
          errorEnvelopeSchema.safeParse(JSON.parse(text)).success,
          `${id}: ${text}`,
        ).toBe(true);
        triggered++;
      }
    }
    expect(triggered).toBeGreaterThan(0);
  });

  it("parses a real 200 body with each operation's response schema", async () => {
    const byKey = new Map(
      Object.entries(OPERATIONS).map(
        ([id, op]) => [key(op), { id, op }] as const,
      ),
    );
    for (const row of ROUTE_TABLE) {
      const entry = byKey.get(key(row));
      expect(entry, `${key(row)} has no operation`).toBeDefined();
      const { id, op } = entry!;
      const res = await w.get(concrete(row.path));
      const text = await res.text();
      expect(res.status, `${id}: ${text}`).toBe(200);
      const parsed = op.response.safeParse(JSON.parse(text));
      expect(
        parsed.success,
        `${id}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`,
      ).toBe(true);
    }
  });
});
