// Generated-surface guard (07-4d): OPERATIONS, ROUTE_TABLE and the mounted
// router must describe the same endpoints, and every 200 body must satisfy the
// response schema the operation names. Adding a route without an operation
// (or the reverse) fails here.
import { OPERATIONS } from "@guia-la/contracts";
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
    expect(new Set(operationKeys()).size).toBe(operationKeys().length);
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
