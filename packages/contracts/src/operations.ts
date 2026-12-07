// The operation surface (07-4d, 07-5): every mounted route is listed here
// once, public and admin; apps/api/test/operations.test.ts proves this set
// equals ROUTE_TABLE and the mounted router. Reuse the route validators and
// response schemas: nothing in this file duplicates a contract.
import type { z } from "zod";

import { boatParamsSchema, boatQuerySchema, boatResponseSchema } from "./boats";
import {
  destinationParamsSchema,
  destinationQuerySchema,
  destinationResponseSchema,
} from "./destination";
import { buildResponseSchema } from "./envelope";
import {
  placeListQuerySchema,
  placeListResponseSchema,
  placeParamsSchema,
  placeQuerySchema,
  placeResponseSchema,
} from "./place";
import { tideParamsSchema, tideQuerySchema, tideResponseSchema } from "./tides";
import { whoamiQuerySchema, whoamiResponseSchema } from "./whoami";

/** The security scheme names a caller must satisfy. */
export type SecurityScheme = "cfAccess";

/** Params/query are zod objects whose shape names the path/query parameters. */
export type Operation = {
  readonly method: "GET";
  /** Hono syntax; the OpenAPI builder converts `:name` to `{name}`. */
  readonly path: string;
  readonly params: z.ZodObject | undefined;
  readonly query: z.ZodObject | undefined;
  /** The success envelope the route returns on 200. */
  readonly response: z.ZodType;
  /** Statuses that return the error envelope (all share ErrorEnvelope). */
  readonly errors: readonly number[];
  /** Set for a protected route: the security scheme it requires. */
  readonly security?: SecurityScheme;
};

/** GET /v1/destinations/:slug/places: the destination slug only. */
export const listPlacesParamsSchema = placeParamsSchema.pick({ slug: true });

export const OPERATIONS = {
  getMetaBuild: {
    method: "GET",
    path: "/v1/meta/build",
    params: undefined,
    query: undefined,
    response: buildResponseSchema,
    errors: [500],
  },
  getDestination: {
    method: "GET",
    path: "/v1/destinations/:slug",
    params: destinationParamsSchema,
    query: destinationQuerySchema,
    response: destinationResponseSchema,
    errors: [400, 404, 500],
  },
  listPlaces: {
    method: "GET",
    path: "/v1/destinations/:slug/places",
    params: listPlacesParamsSchema,
    query: placeListQuerySchema,
    response: placeListResponseSchema,
    errors: [400, 404, 500],
  },
  getPlace: {
    method: "GET",
    path: "/v1/destinations/:slug/places/:placeSlug",
    params: placeParamsSchema,
    query: placeQuerySchema,
    response: placeResponseSchema,
    errors: [400, 404, 500],
  },
  getNextBoats: {
    method: "GET",
    path: "/v1/destinations/:slug/boats/next",
    params: boatParamsSchema,
    query: boatQuerySchema,
    response: boatResponseSchema,
    errors: [400, 404, 500],
  },
  getTides: {
    method: "GET",
    path: "/v1/destinations/:slug/tides",
    params: tideParamsSchema,
    query: tideQuerySchema,
    response: tideResponseSchema,
    errors: [400, 404, 500],
  },
  getAdminWhoami: {
    method: "GET",
    path: "/v1/admin/destinations/:slug/whoami",
    params: destinationParamsSchema,
    query: whoamiQuerySchema,
    response: whoamiResponseSchema,
    // A destination without a role for the caller is 403, never a 404.
    errors: [400, 401, 403, 500],
    security: "cfAccess",
  },
} as const satisfies Record<string, Operation>;
