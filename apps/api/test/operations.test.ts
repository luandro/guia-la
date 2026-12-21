// Generated-surface guard (07-4d): OPERATIONS, ROUTE_TABLE and the mounted
// router must describe the same endpoints, every 200 body must satisfy the
// response schema the operation names, and the error statuses a table of
// probes observes must equal the statuses the operation declares. Adding a
// route without an operation (or the reverse) fails here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRepositoryContext } from "@guia-la/db";
import type { Repository } from "@guia-la/db";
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
import type { Operation } from "@guia-la/contracts";
import { beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { ROUTE_TABLE, mountedRoutes } from "../src/route-table";
import type { RouteRow } from "../src/route-table";
import { TOKEN } from "./auth/route.test-helper";
import {
  entry,
  placeBody,
  seedAdminPlaces,
  UUID,
} from "./admin/places.test-helper";
import { mediaBody } from "./admin/writes.test-helper";
import { serviceBody } from "./admin/services.test-helper";
import { EDITORS, FIXED_NOW, IDS, SERVICE, world } from "./seed.test-helper";
import type { World } from "./seed.test-helper";
import { seedRows } from "@guia-la/db/test-support";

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
  serviceSlug: "mototaxi",
  // The admin place routes name a place by UUID; beforeEach seeds one per destination.
  placeId: UUID.a.draft,
  // 08-5c: the editor service routes name the world's published service by UUID.
  serviceId: SERVICE.a,
  // routeIdOf("SEED-A pier", "SEED-A island"); boat-route-route.test.ts
  // checks the same derivation.
  routeId: "r-3306191e662d0acf",
};

/** The world's seeded slugs make every path concrete. */
function concrete(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_match, name: string) => {
    const value = SAMPLE[name];
    if (value === undefined) throw new Error(`no sample value for :${name}`);
    return value;
  });
}

/**
 * A repository whose every method, at any depth, rejects: a database that is
 * down. Reading any property returns the same stand-in, so
 * `repo.places.list()` rejects exactly like `repo.destination.get()`.
 */
const DATABASE_DOWN = new Proxy<() => Promise<never>>(
  () => Promise.reject(new Error("injected: database down")),
  {
    // Nothing may read a thenable here: awaiting it would never settle.
    get: (_target, property) =>
      property === "then" ? undefined : DATABASE_DOWN,
  },
) as unknown as Repository;

/** One request and the status it must produce. */
interface Probe {
  status: number;
  path: string;
  /** The request method; GET when absent. */
  method?: "POST" | "PATCH";
  /** The request body, sent as JSON text. */
  body?: unknown;
  /** false sends the body without the JSON Content-Type (default: with it). */
  jsonType?: boolean;
  /** The Sec-Fetch-Site header. */
  site?: string;
  /** The dependency that fails for this request; none means the seeded app. */
  app?: "database down" | "clock down";
  /** The editor the request carries a valid Access token for; none is anonymous. */
  as?: string;
}

/** A valid create body for the probe paths. */
const CREATE = placeBody();
const ADMIN = "/v1/admin/destinations";
const DETAIL = `${ADMIN}/cotijuba/places/${UUID.a.draft}`;
const PUBLISH = `${DETAIL}/publish`;
const UNPUBLISH = `${DETAIL}/unpublish`;
const SERVICES = `${ADMIN}/cotijuba/services`;
const SERVICE_DETAIL = `${SERVICES}/${SERVICE.a}`;
/** A draft service of A with only a pt-BR entry, owned by nobody: publish refuses it. */
const SERVICE_UNPUBLISHABLE = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c33";
const MEDIA = `${DETAIL}/media`;
const COST = `${ADMIN}/cotijuba/cost`;
/** A draft of A with only a pt-BR entry: publishable is false for an en destination. */
const TRANSLATED_ONLY = "3c2d4e6f-8a0b-4c1d-9e2f-3a4b5c6d7e8f";

/**
 * The error probes, written from what each route does and never read from
 * OPERATIONS[id].errors: the test compares what they observe with that list,
 * so, for the documented GET method, a declared status nothing reaches, or a
 * reachable status nothing declares, fails. Another method gets the router's
 * 405, behaviour outside the documented operations.
 */
const PROBES: Record<string, Probe[]> = {
  getMetaBuild: [
    // The handler reads nothing but the clock.
    { status: 500, path: "/v1/meta/build", app: "clock down" },
  ],
  getDestination: [
    { status: 400, path: "/v1/destinations/nowhere?__unknown=1" },
    { status: 400, path: "/v1/destinations/Not_A_Slug" },
    { status: 404, path: "/v1/destinations/nowhere" },
    // Seeded with a name the destination contract rejects.
    { status: 404, path: "/v1/destinations/vazio" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba",
      app: "database down",
    },
  ],
  listPlaces: [
    { status: 400, path: "/v1/destinations/nowhere/places?__unknown=1" },
    { status: 400, path: "/v1/destinations/cotijuba/places?limit=0" },
    { status: 400, path: "/v1/destinations/cotijuba/places?limit=101" },
    {
      status: 400,
      path: "/v1/destinations/cotijuba/places?category=Bad%20Cat",
    },
    { status: 400, path: "/v1/destinations/cotijuba/places?locale=xx" },
    { status: 404, path: "/v1/destinations/nowhere/places" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/places",
      app: "database down",
    },
  ],
  getPlace: [
    { status: 400, path: "/v1/destinations/nowhere/places/nope?__unknown=1" },
    { status: 400, path: "/v1/destinations/cotijuba/places/praia?locale=xx" },
    { status: 404, path: "/v1/destinations/nowhere/places/nope" },
    { status: 404, path: "/v1/destinations/cotijuba/places/nope" },
    // A draft, one without default-locale text, one that fails the contract.
    { status: 404, path: "/v1/destinations/cotijuba/places/rascunho" },
    { status: 404, path: "/v1/destinations/cotijuba/places/orfa" },
    { status: 404, path: "/v1/destinations/cotijuba/places/ruim" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/places/praia",
      app: "database down",
    },
  ],
  getNextBoats: [
    { status: 400, path: "/v1/destinations/nowhere/boats/next?__unknown=1" },
    { status: 400, path: "/v1/destinations/cotijuba/boats/next?limit=21" },
    { status: 400, path: "/v1/destinations/cotijuba/boats/next?limit=abc" },
    { status: 404, path: "/v1/destinations/nowhere/boats/next" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/boats/next",
      app: "database down",
    },
  ],
  listBoatSchedules: [
    {
      status: 400,
      path: "/v1/destinations/nowhere/boats/schedules?__unknown=1",
    },
    { status: 400, path: "/v1/destinations/cotijuba/boats/schedules?limit=1" },
    { status: 404, path: "/v1/destinations/nowhere/boats/schedules" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/boats/schedules",
      app: "database down",
    },
  ],
  getBoatRoute: [
    {
      status: 400,
      path: "/v1/destinations/nowhere/boats/routes/r-0000000000000000?__unknown=1",
    },
    { status: 400, path: "/v1/destinations/cotijuba/boats/routes/not-a-route" },
    {
      status: 404,
      path: "/v1/destinations/nowhere/boats/routes/r-0000000000000000",
    },
    {
      status: 404,
      path: "/v1/destinations/cotijuba/boats/routes/r-0000000000000000",
    },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/boats/routes/r-0000000000000000",
      app: "database down",
    },
  ],
  getTides: [
    // The day is the server's to pick: asking for one is an unknown key.
    { status: 400, path: "/v1/destinations/nowhere/tides?day=2026-12-06" },
    { status: 404, path: "/v1/destinations/nowhere/tides" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/tides",
      app: "database down",
    },
  ],
  listLocalServices: [
    { status: 400, path: "/v1/destinations/nowhere/services?__unknown=1" },
    { status: 400, path: "/v1/destinations/cotijuba/services?limit=101" },
    { status: 400, path: "/v1/destinations/cotijuba/services?locale=xx" },
    { status: 404, path: "/v1/destinations/nowhere/services" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/services",
      app: "database down",
    },
  ],
  getLocalService: [
    { status: 400, path: "/v1/destinations/cotijuba/services/Not_A_Slug" },
    { status: 404, path: "/v1/destinations/nowhere/services/mototaxi" },
    { status: 404, path: "/v1/destinations/cotijuba/services/nope" },
    {
      status: 500,
      path: "/v1/destinations/cotijuba/services/mototaxi",
      app: "database down",
    },
  ],
  getAdminWhoami: [
    // The token is checked first: a bad path is 401 without one.
    { status: 401, path: "/v1/admin/destinations/cotijuba/whoami" },
    { status: 401, path: "/v1/admin/destinations/Not_A_Slug/whoami" },
    // Then the path, then the role of the path's destination.
    {
      status: 400,
      path: "/v1/admin/destinations/Not_A_Slug/whoami",
      as: EDITORS.a,
    },
    {
      status: 400,
      path: "/v1/admin/destinations/cotijuba/whoami?__unknown=1",
      as: EDITORS.a,
    },
    // An Access user with no role, and a role held for another destination.
    {
      status: 403,
      path: "/v1/admin/destinations/cotijuba/whoami",
      as: EDITORS.stranger,
    },
    {
      status: 403,
      path: "/v1/admin/destinations/serra/whoami",
      as: EDITORS.a,
    },
    // An unknown destination is 403, never a 404 that says it is unknown.
    {
      status: 403,
      path: "/v1/admin/destinations/nowhere/whoami",
      as: EDITORS.a,
    },
    {
      status: 500,
      path: "/v1/admin/destinations/cotijuba/whoami",
      as: EDITORS.a,
      app: "database down",
    },
  ],
  // 07-6a. The token is checked first; then the path, then the role of the
  // path's destination; only then the write guards and the body.
  listAdminPlaces: [
    { status: 401, path: `${ADMIN}/cotijuba/places` },
    { status: 400, path: `${ADMIN}/Not_A_Slug/places`, as: EDITORS.a },
    { status: 400, path: `${ADMIN}/cotijuba/places?limit=0`, as: EDITORS.a },
    { status: 400, path: `${ADMIN}/cotijuba/places?limit=101`, as: EDITORS.a },
    {
      status: 400,
      path: `${ADMIN}/cotijuba/places?status=draft`,
      as: EDITORS.a,
    },
    // "/w" is base64url for one byte that is no UTF-8 text.
    {
      status: 400,
      path: `${ADMIN}/cotijuba/places?cursor=%2Fw`,
      as: EDITORS.a,
    },
    { status: 403, path: `${ADMIN}/cotijuba/places`, as: EDITORS.stranger },
    { status: 403, path: `${ADMIN}/cotijuba/places`, as: EDITORS.b },
    {
      status: 500,
      path: `${ADMIN}/cotijuba/places`,
      as: EDITORS.a,
      app: "database down",
    },
  ],
  createAdminPlace: [
    {
      status: 401,
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      body: CREATE,
    },
    {
      status: 403,
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      body: CREATE,
      as: EDITORS.b,
    },
    {
      status: 400,
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      body: { ...CREATE, destination_id: "d-b" },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      // Valid JSON, sent with the wrong Content-Type.
      body: CREATE,
      jsonType: false,
      as: EDITORS.a,
    },
    {
      status: 400,
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      // 40 KiB of license: over the body cap.
      body: { ...CREATE, license: "x".repeat(40 * 1024) },
      as: EDITORS.a,
    },
    {
      status: 409,
      // "praia" is a seeded place of Cotijuba.
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      body: { ...CREATE, slug: "praia" },
      as: EDITORS.a,
    },
    {
      status: 422,
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      body: { ...CREATE, category_id: "nope" },
      as: EDITORS.a,
    },
    {
      status: 500,
      path: `${ADMIN}/cotijuba/places`,
      method: "POST",
      body: CREATE,
      as: EDITORS.a,
      app: "database down",
    },
  ],
  getAdminPlace: [
    { status: 401, path: DETAIL },
    // A seeded place whose id is not a UUID.
    { status: 400, path: `${ADMIN}/cotijuba/places/pa-praia`, as: EDITORS.a },
    {
      status: 400,
      path: `${ADMIN}/Not_A_Slug/places/${UUID.a.draft}`,
      as: EDITORS.a,
    },
    { status: 403, path: DETAIL, as: EDITORS.b },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.missing}`,
      as: EDITORS.a,
    },
    // A Serra place under the Cotijuba slug is not found, not forbidden.
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.b.draft}`,
      as: EDITORS.a,
    },
    { status: 500, path: DETAIL, as: EDITORS.a, app: "database down" },
  ],
  updateAdminPlace: [
    {
      status: 401,
      path: DETAIL,
      method: "PATCH",
      body: { version: 1, lat: 1 },
    },
    {
      status: 400,
      path: `${ADMIN}/cotijuba/places/pa-praia`,
      method: "PATCH",
      body: { version: 1, lat: 1 },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: DETAIL,
      method: "PATCH",
      // The version alone sets no field.
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: DETAIL,
      method: "PATCH",
      body: { version: 1, lat: 1 },
      jsonType: false,
      as: EDITORS.a,
    },
    {
      status: 403,
      path: DETAIL,
      method: "PATCH",
      body: { version: 1, lat: 1 },
      as: EDITORS.b,
    },
    {
      status: 403,
      path: DETAIL,
      method: "PATCH",
      body: { version: 1, lat: 1 },
      site: "cross-site",
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.missing}`,
      method: "PATCH",
      body: { version: 1, lat: 1 },
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.b.draft}`,
      method: "PATCH",
      body: { version: 1, lat: 1 },
      as: EDITORS.a,
    },
    {
      status: 409,
      path: DETAIL,
      method: "PATCH",
      // No row is at version 9.
      body: { version: 9, lat: 1 },
      as: EDITORS.a,
    },
    {
      status: 409,
      path: DETAIL,
      method: "PATCH",
      // "praia" is a slug Cotijuba already holds.
      body: { version: 1, slug: "praia" },
      as: EDITORS.a,
    },
    {
      status: 422,
      path: DETAIL,
      method: "PATCH",
      body: { version: 1, category_id: "nope" },
      as: EDITORS.a,
    },
    {
      status: 500,
      path: DETAIL,
      method: "PATCH",
      body: { version: 1, lat: 1 },
      as: EDITORS.a,
      app: "database down",
    },
  ],
  // 07-6b. Same order: token, path, role, write guards, body, then the place.
  publishAdminPlace: [
    { status: 401, path: PUBLISH, method: "POST", body: { version: 1 } },
    {
      status: 400,
      path: `${ADMIN}/Not_A_Slug/places/${UUID.a.draft}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: PUBLISH,
      method: "POST",
      body: {},
      as: EDITORS.a,
    },
    {
      status: 400,
      path: PUBLISH,
      method: "POST",
      body: { version: 1, status: "published" },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: PUBLISH,
      method: "POST",
      body: { version: 1 },
      jsonType: false,
      as: EDITORS.a,
    },
    {
      status: 403,
      path: PUBLISH,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.b,
    },
    {
      // An editor of the destination, but not the place's creator.
      status: 403,
      path: PUBLISH,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 403,
      path: PUBLISH,
      method: "POST",
      body: { version: 1 },
      site: "cross-site",
      as: EDITORS.adminA,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.b.draft}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.missing}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 409,
      path: PUBLISH,
      method: "POST",
      // No row is at version 9.
      body: { version: 9 },
      as: EDITORS.adminA,
    },
    {
      status: 422,
      path: `${ADMIN}/cotijuba/places/${TRANSLATED_ONLY}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.adminA,
    },
    {
      status: 500,
      path: PUBLISH,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.adminA,
      app: "database down",
    },
  ],
  unpublishAdminPlace: [
    { status: 401, path: UNPUBLISH, method: "POST", body: { version: 1 } },
    {
      status: 400,
      path: `${ADMIN}/Not_A_Slug/places/${UUID.a.draft}/unpublish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: UNPUBLISH,
      method: "POST",
      body: {},
      as: EDITORS.a,
    },
    {
      status: 400,
      path: UNPUBLISH,
      method: "POST",
      body: { version: 1, status: "draft" },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: UNPUBLISH,
      method: "POST",
      body: { version: 1 },
      jsonType: false,
      as: EDITORS.a,
    },
    {
      status: 403,
      path: UNPUBLISH,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.b,
    },
    {
      status: 403,
      path: UNPUBLISH,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.b.draft}/unpublish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.missing}/unpublish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      // No row is at version 9.
      status: 409,
      path: UNPUBLISH,
      method: "POST",
      body: { version: 9 },
      as: EDITORS.adminA,
    },
    {
      status: 500,
      path: UNPUBLISH,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.adminA,
      app: "database down",
    },
  ],
  registerAdminMedia: [
    { status: 401, path: MEDIA, method: "POST", body: mediaBody() },
    {
      status: 400,
      path: `${ADMIN}/Not_A_Slug/places/${UUID.a.draft}/media`,
      method: "POST",
      body: mediaBody(),
      as: EDITORS.a,
    },
    {
      status: 400,
      path: MEDIA,
      method: "POST",
      body: mediaBody({ place_id: UUID.a.draft }),
      as: EDITORS.a,
    },
    {
      status: 400,
      path: MEDIA,
      method: "POST",
      body: mediaBody(),
      jsonType: false,
      as: EDITORS.a,
    },
    {
      status: 403,
      path: MEDIA,
      method: "POST",
      body: mediaBody(),
      as: EDITORS.b,
    },
    {
      status: 403,
      path: MEDIA,
      method: "POST",
      body: mediaBody(),
      site: "cross-site",
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.b.draft}/media`,
      method: "POST",
      body: mediaBody(),
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${ADMIN}/cotijuba/places/${UUID.missing}/media`,
      method: "POST",
      body: mediaBody(),
      as: EDITORS.a,
    },
    {
      status: 422,
      path: MEDIA,
      method: "POST",
      body: mediaBody({ license: undefined }),
      as: EDITORS.a,
    },
    {
      status: 422,
      path: MEDIA,
      method: "POST",
      body: mediaBody({ attribution: undefined }),
      as: EDITORS.a,
    },
    {
      status: 500,
      path: MEDIA,
      method: "POST",
      body: mediaBody(),
      as: EDITORS.a,
      app: "database down",
    },
  ],
  // 08-5c: the editor service routes. Token, then path, then the role of the
  // path's destination, then the write guards and the body.
  listAdminServices: [
    { status: 401, path: SERVICES },
    { status: 400, path: `${ADMIN}/Not_A_Slug/services`, as: EDITORS.a },
    { status: 400, path: `${SERVICES}?limit=0`, as: EDITORS.a },
    { status: 400, path: `${SERVICES}?cursor=%2Fw`, as: EDITORS.a },
    { status: 400, path: `${SERVICES}?status=draft`, as: EDITORS.a },
    { status: 403, path: SERVICES, as: EDITORS.b },
    { status: 403, path: SERVICES, as: EDITORS.stranger },
    { status: 500, path: SERVICES, as: EDITORS.a, app: "database down" },
  ],
  createAdminService: [
    { status: 401, path: SERVICES, method: "POST", body: serviceBody() },
    {
      status: 400,
      path: SERVICES,
      method: "POST",
      body: serviceBody("a", { status: "published" }),
      as: EDITORS.a,
    },
    {
      status: 400,
      path: SERVICES,
      method: "POST",
      body: serviceBody("a", { contact_phone: "call me" }),
      as: EDITORS.a,
    },
    {
      status: 400,
      path: SERVICES,
      method: "POST",
      body: serviceBody(),
      jsonType: false,
      as: EDITORS.a,
    },
    {
      status: 403,
      path: SERVICES,
      method: "POST",
      body: serviceBody(),
      as: EDITORS.b,
    },
    {
      status: 403,
      path: SERVICES,
      method: "POST",
      body: serviceBody(),
      site: "cross-site",
      as: EDITORS.a,
    },
    {
      status: 409,
      path: SERVICES,
      method: "POST",
      body: serviceBody("a", { slug: "mototaxi" }),
      as: EDITORS.a,
    },
    {
      // A published contact without the person's consent.
      status: 422,
      path: SERVICES,
      method: "POST",
      body: serviceBody("a", {
        contact_phone: "(00) 0000-0009",
        publish_contact: true,
      }),
      as: EDITORS.a,
    },
    {
      // Another destination's place.
      status: 422,
      path: SERVICES,
      method: "POST",
      body: serviceBody("b"),
      as: EDITORS.a,
    },
    {
      status: 500,
      path: SERVICES,
      method: "POST",
      body: serviceBody(),
      as: EDITORS.a,
      app: "database down",
    },
  ],
  getAdminService: [
    { status: 401, path: SERVICE_DETAIL },
    {
      status: 400,
      path: `${SERVICES}/-not-an-id`,
      as: EDITORS.a,
    },
    { status: 403, path: SERVICE_DETAIL, as: EDITORS.b },
    {
      status: 404,
      path: `${SERVICES}/${SERVICE.b}`,
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${SERVICES}/${UUID.missing}`,
      as: EDITORS.a,
    },
    {
      status: 500,
      path: SERVICE_DETAIL,
      as: EDITORS.a,
      app: "database down",
    },
  ],
  updateAdminService: [
    {
      status: 401,
      path: SERVICE_DETAIL,
      method: "PATCH",
      body: { version: 1, license: "x" },
    },
    {
      status: 400,
      path: SERVICE_DETAIL,
      method: "PATCH",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 400,
      path: SERVICE_DETAIL,
      method: "PATCH",
      body: { version: 1, created_by: "x" },
      as: EDITORS.a,
    },
    {
      status: 403,
      path: SERVICE_DETAIL,
      method: "PATCH",
      body: { version: 1, license: "x" },
      as: EDITORS.b,
    },
    {
      status: 404,
      path: `${SERVICES}/${SERVICE.b}`,
      method: "PATCH",
      body: { version: 1, license: "x" },
      as: EDITORS.a,
    },
    {
      status: 409,
      path: SERVICE_DETAIL,
      method: "PATCH",
      body: { version: 9, license: "x" },
      as: EDITORS.a,
    },
    {
      // Keeping the contact published while withdrawing consent.
      status: 422,
      path: SERVICE_DETAIL,
      method: "PATCH",
      body: { version: 1, contact_consent: false, publish_contact: true },
      as: EDITORS.a,
    },
    {
      status: 500,
      path: SERVICE_DETAIL,
      method: "PATCH",
      body: { version: 1, license: "x" },
      as: EDITORS.a,
      app: "database down",
    },
  ],
  publishAdminService: [
    {
      status: 401,
      path: `${SERVICE_DETAIL}/publish`,
      method: "POST",
      body: { version: 1 },
    },
    {
      status: 400,
      path: `${SERVICE_DETAIL}/publish`,
      method: "POST",
      body: { version: 1, status: "published" },
      as: EDITORS.a,
    },
    {
      status: 403,
      path: `${SERVICE_DETAIL}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.b,
    },
    {
      status: 404,
      path: `${SERVICES}/${UUID.missing}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 409,
      path: `${SERVICE_DETAIL}/publish`,
      method: "POST",
      body: { version: 9 },
      as: EDITORS.a,
    },
    {
      status: 422,
      path: `${SERVICES}/${SERVICE_UNPUBLISHABLE}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.adminA,
    },
    {
      status: 500,
      path: `${SERVICE_DETAIL}/publish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
      app: "database down",
    },
  ],
  unpublishAdminService: [
    {
      status: 401,
      path: `${SERVICE_DETAIL}/unpublish`,
      method: "POST",
      body: { version: 1 },
    },
    {
      status: 400,
      path: `${SERVICE_DETAIL}/unpublish`,
      method: "POST",
      body: {},
      as: EDITORS.a,
    },
    {
      // An editor of the destination who did not create the service.
      status: 403,
      path: `${SERVICES}/${SERVICE_UNPUBLISHABLE}/unpublish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 404,
      path: `${SERVICES}/${UUID.missing}/unpublish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
    },
    {
      status: 409,
      path: `${SERVICE_DETAIL}/unpublish`,
      method: "POST",
      body: { version: 9 },
      as: EDITORS.a,
    },
    {
      status: 500,
      path: `${SERVICE_DETAIL}/unpublish`,
      method: "POST",
      body: { version: 1 },
      as: EDITORS.a,
      app: "database down",
    },
  ],
  // 07-12. Token, then path, then the admin role, then the query and range.
  getAdminCost: [
    { status: 401, path: COST },
    {
      status: 400,
      path: `${ADMIN}/Not_A_Slug/cost`,
      as: EDITORS.adminA,
    },
    {
      status: 400,
      path: `${COST}?__unknown=1`,
      as: EDITORS.adminA,
    },
    {
      status: 400,
      path: `${COST}?from=2026-02-30`,
      as: EDITORS.adminA,
    },
    {
      status: 400,
      path: `${COST}?from=2026-12-07&to=2026-12-06`,
      as: EDITORS.adminA,
    },
    {
      status: 400,
      path: `${COST}?from=2026-01-01&to=2026-12-31`,
      as: EDITORS.adminA,
    },
    // An editor of the destination is not an admin; an admin of A has no
    // role for B (an unknown destination is the same 403, never a 404).
    { status: 403, path: COST, as: EDITORS.a },
    {
      status: 403,
      path: `${ADMIN}/serra/cost`,
      as: EDITORS.adminA,
    },
    { status: 403, path: `${ADMIN}/nowhere/cost`, as: EDITORS.adminA },
    {
      status: 500,
      path: COST,
      as: EDITORS.adminA,
      app: "database down",
    },
  ],
};

/**
 * The app a probe runs against. A failing dependency goes in through the same
 * option the Worker entry uses for the real one.
 */
function appFor(probe: Probe): ReturnType<typeof createApp> {
  if (probe.app === "clock down") {
    return createApp({
      now: () => {
        throw new Error("injected: clock down");
      },
    });
  }
  if (probe.app === "database down") {
    return createApp({
      repo: {
        ...createRepositoryContext({ DB: w.stand }),
        forDestination: () => DATABASE_DOWN,
        resolveEditorRoleFor: () =>
          Promise.reject(new Error("injected: database down")),
      },
      auth: w.auth,
      // The admin probe carries a token minted for FIXED_NOW.
      now: () => FIXED_NOW,
    });
  }
  return w.app;
}

/** The request a probe sends: its Access token when it has one, and its body. */
async function requestOf(probe: Probe): Promise<RequestInit> {
  const headers: Record<string, string> =
    probe.as === undefined ? {} : { [TOKEN]: await w.token(probe.as) };
  if (probe.body !== undefined) {
    if (probe.jsonType !== false) headers["content-type"] = "application/json";
  }
  if (probe.site !== undefined) headers["sec-fetch-site"] = probe.site;
  return {
    method: probe.method ?? "GET",
    headers,
    body: probe.body === undefined ? undefined : JSON.stringify(probe.body),
  };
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
  // The admin place routes read and write a place named by UUID.
  await seedAdminPlaces(w);
  // A draft with only a pt-BR entry: the publish route refuses it (no default-locale content).
  await seedRows(w.stand, w.a, "places", [
    {
      id: TRANSLATED_ONLY,
      slug: "so-traducao",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { "pt-BR": entry("SEED-A SO TRADUCAO") },
      source: "seed-A",
      sourceUrl: "https://example.invalid/a",
      checkedAt: new Date("2026-11-01T00:00:00.000Z"),
      license: "CC-BY-4.0",
      status: "draft",
    },
  ]);
  await seedRows(w.stand, w.a, "localServices", [
    {
      id: SERVICE_UNPUBLISHABLE,
      slug: "so-traducao",
      placeId: IDS.a.place,
      content: { "pt-BR": entry("SEED-A SERVICO SO TRADUCAO") },
      contactPhone: null,
      contactEmail: null,
      contactConsent: false,
      publishContact: false,
      source: "seed-A",
      sourceUrl: "https://example.invalid/a",
      checkedAt: new Date("2026-11-01T00:00:00.000Z"),
      license: "CC-BY-4.0",
      status: "draft",
    },
  ]);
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

  it("names the media registration registerAdminMedia", () => {
    expect(Object.keys(OPERATIONS)).toContain("registerAdminMedia");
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
      ["boat-schedules.ts", ["listBoatSchedules", "getBoatRoute"]],
      ["tides.ts", ["getTides"]],
      ["services.ts", ["listLocalServices", "getLocalService"]],
      ["admin/whoami.ts", ["getAdminWhoami"]],
      [
        "admin/places.ts",
        [
          "listAdminPlaces",
          "createAdminPlace",
          "getAdminPlace",
          "updateAdminPlace",
        ],
      ],
      ["admin/publish.ts", ["publishAdminPlace", "unpublishAdminPlace"]],
      ["admin/media.ts", ["registerAdminMedia"]],
      ["admin/cost.ts", ["getAdminCost"]],
      [
        "admin/services.ts",
        [
          "listAdminServices",
          "createAdminService",
          "getAdminService",
          "updateAdminService",
          "publishAdminService",
          "unpublishAdminService",
        ],
      ],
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

  it("answers exactly the error statuses it declares, each in the error envelope", async () => {
    // An operation without probes, or a probe for no operation, is a gap.
    expect(Object.keys(PROBES).sort(), "probe table").toEqual(
      Object.keys(OPERATIONS).sort(),
    );
    for (const [id, op] of Object.entries(OPERATIONS)) {
      const observed = new Set<number>();
      for (const probe of PROBES[id] ?? []) {
        // Each request is its own invocation, as in production.
        w.stand.resetInvocation();
        const res = await appFor(probe).request(
          probe.path,
          await requestOf(probe),
        );
        const text = await res.text();
        const at = `${id} [${probe.app ?? "seeded"}] ${probe.path}`;
        expect(res.status, `${at}: ${text}`).toBe(probe.status);
        expect(
          errorEnvelopeSchema.safeParse(JSON.parse(text)).success,
          `${at}: ${text}`,
        ).toBe(true);
        observed.add(res.status);
      }
      expect([...observed].sort(), `${id}: observed and declared`).toEqual(
        [...op.errors].sort(),
      );
    }
  });

  it("parses a real success body with each operation's response schema", async () => {
    const byKey = new Map(
      Object.entries(OPERATIONS).map(
        ([id, op]) => [key(op), { id, op }] as const,
      ),
    );
    for (const row of ROUTE_TABLE) {
      const entry = byKey.get(key(row));
      expect(entry, `${key(row)} has no operation`).toBeDefined();
      const { id, op } = entry!;
      // Widened: successStatus exists on a create only.
      const operation: Operation = op;
      const res = await successOf(w, row);
      const text = await res.text();
      expect(res.status, `${id}: ${text}`).toBe(operation.successStatus ?? 200);
      const parsed = op.response.safeParse(JSON.parse(text));
      expect(
        parsed.success,
        `${id}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`,
      ).toBe(true);
    }
  });
});

/**
 * The request that makes a route answer its success status: what the route
 * table says it is, sent as an editor of its destination (public routes go
 * bare). A create sends a valid body; a patch sends the seeded draft's
 * version. The 07-6b writes are sent by an admin of A, who may publish any
 * place, and unpublish first publishes the draft it takes back.
 */
async function successOf(w: World, row: RouteRow): Promise<Response> {
  const path = concrete(row.path);
  const admin = async (): Promise<Record<string, string>> => ({
    [TOKEN]: await w.token(EDITORS.adminA),
    "content-type": "application/json",
  });
  const stateOf = async (placePath: string) => {
    const read = await w.get(placePath, { headers: await admin() });
    const answered = (await read.json()) as {
      data: { version: number; status: string };
    };
    return answered.data;
  };
  if (path.endsWith("/publish")) {
    const place = await stateOf(path.replace(/\/publish$/, ""));
    if (place.status === "published") {
      const unp = await w.get(path.replace(/\/publish$/, "/unpublish"), {
        method: "POST",
        body: JSON.stringify({ version: place.version }),
        headers: await admin(),
      });
      expect(unp.status, await unp.text()).toBe(200);
      place.version += 1;
    }
    return w.get(path, {
      method: "POST",
      body: JSON.stringify({ version: place.version }),
      headers: await admin(),
    });
  }
  if (path.endsWith("/unpublish")) {
    const place = await stateOf(path.replace(/\/unpublish$/, ""));
    if (place.status !== "published") {
      const published = await w.get(path.replace(/\/unpublish$/, "/publish"), {
        method: "POST",
        body: JSON.stringify({ version: place.version }),
        headers: await admin(),
      });
      expect(published.status, await published.text()).toBe(200);
      place.version += 1;
    }
    return w.get(path, {
      method: "POST",
      body: JSON.stringify({ version: place.version }),
      headers: await admin(),
    });
  }
  if (path.endsWith("/media")) {
    return w.get(path, {
      method: "POST",
      body: JSON.stringify(mediaBody()),
      headers: await admin(),
    });
  }
  const auth =
    row.auth === "public"
      ? {}
      : {
          [TOKEN]: await w.token(
            row.auth === "admin" ? EDITORS.adminA : EDITORS.a,
          ),
        };
  if (row.method === "GET") return w.get(path, { headers: auth });
  const body =
    row.method === "POST"
      ? JSON.stringify(path.endsWith("/services") ? serviceBody() : placeBody())
      : JSON.stringify({ version: 1, source: "synthetic" });
  return w.get(path, {
    method: row.method,
    body,
    headers: { ...auth, "content-type": "application/json" },
  });
}
