// The public operation surface (07-4d). Every mounted public route is listed
// here once; apps/api/test/operations.test.ts proves this set equals ROUTE_TABLE
// and the mounted router. Reuse the route validators and response schemas:
// nothing in this file duplicates a contract.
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
} as const satisfies Record<string, Operation>;
