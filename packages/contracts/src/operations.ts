// The operation surface (07-4d, 07-5): every mounted route is listed here
// once, public and admin; apps/api/test/operations.test.ts proves this set
// equals ROUTE_TABLE and the mounted router. Reuse the route validators and
// response schemas: nothing in this file duplicates a contract.
import type { z } from "zod";

import {
  adminPlaceCreateBodySchema,
  adminPlaceListParamsSchema,
  adminPlaceListQuerySchema,
  adminPlaceListResponseSchema,
  adminPlaceParamsSchema,
  adminPlaceQuerySchema,
  adminPlaceResponseSchema,
  adminPlaceUpdateBodySchema,
} from "./admin-place";
import { adminPlaceVersionBodySchema } from "./admin-publish";
import {
  adminCostParamsSchema,
  adminCostQuerySchema,
  adminCostResponseSchema,
} from "./admin-cost";
import {
  adminMediaCreateBodySchema,
  adminMediaResponseSchema,
} from "./admin-media";
import {
  boatRouteParamsSchema,
  boatRouteQuerySchema,
  boatRouteResponseSchema,
  boatScheduleListParamsSchema,
  boatScheduleListQuerySchema,
  boatScheduleListResponseSchema,
} from "./boat-schedules";
import {
  boatNextResponseSchema,
  boatParamsSchema,
  boatQuerySchema,
} from "./boats";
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
import {
  adminServiceCreateBodySchema,
  adminServiceListParamsSchema,
  adminServiceListQuerySchema,
  adminServiceListResponseSchema,
  adminServiceParamsSchema,
  adminServiceQuerySchema,
  adminServiceResponseSchema,
  adminServiceUpdateBodySchema,
} from "./admin-service";
import {
  listLocalServicesParamsSchema,
  localServiceListQuerySchema,
  localServiceListResponseSchema,
  localServiceParamsSchema,
  localServiceQuerySchema,
  localServiceResponseSchema,
} from "./local-service";
import { tideParamsSchema, tideQuerySchema, tideResponseSchema } from "./tides";
import { whoamiQuerySchema, whoamiResponseSchema } from "./whoami";

/** The security scheme names a caller must satisfy. */
export type SecurityScheme = "cfAccess";

/** Params/query are zod objects whose shape names the path/query parameters. */
export type Operation = {
  readonly method: "GET" | "POST" | "PATCH";
  /** Hono syntax; the OpenAPI builder converts `:name` to `{name}`. */
  readonly path: string;
  readonly params: z.ZodObject | undefined;
  readonly query: z.ZodObject | undefined;
  /** The JSON body a write accepts; a route that takes none declares none. */
  readonly body?: z.ZodType;
  /** The success envelope the route returns on its success status. */
  readonly response: z.ZodType;
  /** A create answers 201; every other route answers 200. */
  readonly successStatus?: 200 | 201;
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
    // The default shape, or the provenance shape for ?provenance=1 (08-3a).
    response: boatNextResponseSchema,
    errors: [400, 404, 500],
  },
  // 08-3a: every route with its current and upcoming schedules.
  listBoatSchedules: {
    method: "GET",
    path: "/v1/destinations/:slug/boats/schedules",
    params: boatScheduleListParamsSchema,
    query: boatScheduleListQuerySchema,
    response: boatScheduleListResponseSchema,
    errors: [400, 404, 500],
  },
  // 08-3a: one route's schedules and its next seven local days.
  getBoatRoute: {
    method: "GET",
    path: "/v1/destinations/:slug/boats/routes/:routeId",
    params: boatRouteParamsSchema,
    query: boatRouteQuerySchema,
    response: boatRouteResponseSchema,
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
  // 08-5: the editorially verified local services (moto-taxis first).
  listLocalServices: {
    method: "GET",
    path: "/v1/destinations/:slug/services",
    params: listLocalServicesParamsSchema,
    query: localServiceListQuerySchema,
    response: localServiceListResponseSchema,
    errors: [400, 404, 500],
  },
  getLocalService: {
    method: "GET",
    path: "/v1/destinations/:slug/services/:serviceSlug",
    params: localServiceParamsSchema,
    query: localServiceQuerySchema,
    response: localServiceResponseSchema,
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
  listAdminPlaces: {
    method: "GET",
    path: "/v1/admin/destinations/:slug/places",
    params: adminPlaceListParamsSchema,
    // One page of the drafts: ?limit= sizes it and ?cursor= names the page.
    query: adminPlaceListQuerySchema,
    response: adminPlaceListResponseSchema,
    // The drafts of the path's destination; one without a role is 403, never a 404.
    errors: [400, 401, 403, 500],
    security: "cfAccess",
  },
  createAdminPlace: {
    method: "POST",
    path: "/v1/admin/destinations/:slug/places",
    params: adminPlaceListParamsSchema,
    query: adminPlaceQuerySchema,
    body: adminPlaceCreateBodySchema,
    response: adminPlaceResponseSchema,
    successStatus: 201,
    // 409: the slug is taken in this destination. 422: the category is not one of its own.
    errors: [400, 401, 403, 409, 422, 500],
    security: "cfAccess",
  },
  getAdminPlace: {
    method: "GET",
    path: "/v1/admin/destinations/:slug/places/:placeId",
    params: adminPlaceParamsSchema,
    query: adminPlaceQuerySchema,
    response: adminPlaceResponseSchema,
    // 404: no such place in this destination; another destination's id is the same 404.
    errors: [400, 401, 403, 404, 500],
    security: "cfAccess",
  },
  updateAdminPlace: {
    method: "PATCH",
    path: "/v1/admin/destinations/:slug/places/:placeId",
    params: adminPlaceParamsSchema,
    query: adminPlaceQuerySchema,
    body: adminPlaceUpdateBodySchema,
    response: adminPlaceResponseSchema,
    // 409: the version is stale or the slug is taken. 422: the category is not one of its own.
    errors: [400, 401, 403, 404, 409, 422, 500],
    security: "cfAccess",
  },
  publishAdminPlace: {
    method: "POST",
    path: "/v1/admin/destinations/:slug/places/:placeId/publish",
    params: adminPlaceParamsSchema,
    query: adminPlaceQuerySchema,
    body: adminPlaceVersionBodySchema,
    response: adminPlaceResponseSchema,
    // 403: an editor may change only their own place's state. 409: stale version or wrong state.
    // 422: the place is not publishable (no default-locale entry, no provenance).
    errors: [400, 401, 403, 404, 409, 422, 500],
    security: "cfAccess",
  },
  unpublishAdminPlace: {
    method: "POST",
    path: "/v1/admin/destinations/:slug/places/:placeId/unpublish",
    params: adminPlaceParamsSchema,
    query: adminPlaceQuerySchema,
    body: adminPlaceVersionBodySchema,
    response: adminPlaceResponseSchema,
    // 403: an editor may change only their own place's state. 409: stale version or wrong state.
    errors: [400, 401, 403, 404, 409, 500],
    security: "cfAccess",
  },
  registerAdminMedia: {
    method: "POST",
    path: "/v1/admin/destinations/:slug/places/:placeId/media",
    params: adminPlaceParamsSchema,
    query: adminPlaceQuerySchema,
    body: adminMediaCreateBodySchema,
    response: adminMediaResponseSchema,
    successStatus: 201,
    // 404: the place is not this destination's. 422: no license or attribution.
    errors: [400, 401, 403, 404, 422, 500],
    security: "cfAccess",
  },
  // 08-5c: the editor routes of local services, on the place routes' pattern.
  listAdminServices: {
    method: "GET",
    path: "/v1/admin/destinations/:slug/services",
    params: adminServiceListParamsSchema,
    query: adminServiceListQuerySchema,
    response: adminServiceListResponseSchema,
    errors: [400, 401, 403, 500],
    security: "cfAccess",
  },
  createAdminService: {
    method: "POST",
    path: "/v1/admin/destinations/:slug/services",
    params: adminServiceListParamsSchema,
    query: adminServiceQuerySchema,
    body: adminServiceCreateBodySchema,
    response: adminServiceResponseSchema,
    successStatus: 201,
    // 409: the slug is taken. 422: an unknown place, or a published contact without consent.
    errors: [400, 401, 403, 409, 422, 500],
    security: "cfAccess",
  },
  getAdminService: {
    method: "GET",
    path: "/v1/admin/destinations/:slug/services/:serviceId",
    params: adminServiceParamsSchema,
    query: adminServiceQuerySchema,
    response: adminServiceResponseSchema,
    errors: [400, 401, 403, 404, 500],
    security: "cfAccess",
  },
  updateAdminService: {
    method: "PATCH",
    path: "/v1/admin/destinations/:slug/services/:serviceId",
    params: adminServiceParamsSchema,
    query: adminServiceQuerySchema,
    body: adminServiceUpdateBodySchema,
    response: adminServiceResponseSchema,
    // 409: stale version or taken slug. 422: unknown place, published contact
    // without consent, or a published service left unservable.
    errors: [400, 401, 403, 404, 409, 422, 500],
    security: "cfAccess",
  },
  publishAdminService: {
    method: "POST",
    path: "/v1/admin/destinations/:slug/services/:serviceId/publish",
    params: adminServiceParamsSchema,
    query: adminServiceQuerySchema,
    body: adminPlaceVersionBodySchema,
    response: adminServiceResponseSchema,
    // 403: an editor may change only their own service's state. 422: not publishable.
    errors: [400, 401, 403, 404, 409, 422, 500],
    security: "cfAccess",
  },
  unpublishAdminService: {
    method: "POST",
    path: "/v1/admin/destinations/:slug/services/:serviceId/unpublish",
    params: adminServiceParamsSchema,
    query: adminServiceQuerySchema,
    body: adminPlaceVersionBodySchema,
    response: adminServiceResponseSchema,
    errors: [400, 401, 403, 404, 409, 500],
    security: "cfAccess",
  },
  getAdminCost: {
    method: "GET",
    path: "/v1/admin/destinations/:slug/cost",
    params: adminCostParamsSchema,
    query: adminCostQuerySchema,
    response: adminCostResponseSchema,
    // The destination without a role for the caller is 403, never a 404.
    errors: [400, 401, 403, 500],
    security: "cfAccess",
  },
} as const satisfies Record<string, Operation>;
