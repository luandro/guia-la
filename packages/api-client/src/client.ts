// Typed client for the guia.la API (07-4d, 07-6a): the public reads and the
// editor writes. Types come from the zod contracts; runtime paths, methods
// and whether a body is sent come from operations.gen.ts, which is generated
// from the OpenAPI document. No HTTP library: the injected fetch (global by
// default) is the only transport. Every body is validated against a contract
// schema before it becomes a result. A write body is sent as JSON.
import type { z } from "zod";
import {
  OPERATIONS,
  errorEnvelopeSchema,
  type adminCostParamsSchema,
  type adminCostQuerySchema,
  type adminCostResponseSchema,
  type adminPlaceCreateBodySchema,
  type adminPlaceListParamsSchema,
  type adminPlaceListQuerySchema,
  type adminPlaceListResponseSchema,
  type adminPlaceParamsSchema,
  type adminPlaceQuerySchema,
  type adminPlaceResponseSchema,
  type adminPlaceUpdateBodySchema,
  type adminPlaceVersionBodySchema,
  type adminMediaCreateBodySchema,
  type adminServiceCreateBodySchema,
  type adminServiceListParamsSchema,
  type adminServiceListQuerySchema,
  type adminServiceListResponseSchema,
  type adminServiceParamsSchema,
  type adminServiceQuerySchema,
  type adminServiceResponseSchema,
  type adminServiceUpdateBodySchema,
  type adminMediaResponseSchema,
  type boatParamsSchema,
  type boatQuerySchema,
  type boatNextResponseSchema,
  type boatRouteParamsSchema,
  type boatRouteQuerySchema,
  type boatRouteResponseSchema,
  type boatScheduleListParamsSchema,
  type boatScheduleListQuerySchema,
  type boatScheduleListResponseSchema,
  type buildResponseSchema,
  type destinationParamsSchema,
  type destinationQuerySchema,
  type destinationResponseSchema,
  type listLocalServicesParamsSchema,
  type listPlacesParamsSchema,
  type localServiceListQuerySchema,
  type localServiceListResponseSchema,
  type localServiceParamsSchema,
  type localServiceQuerySchema,
  type localServiceResponseSchema,
  type metaSchema,
  type placeListQuerySchema,
  type placeListResponseSchema,
  type placeParamsSchema,
  type placeQuerySchema,
  type placeResponseSchema,
  type tideParamsSchema,
  type tideQuerySchema,
  type tideResponseSchema,
  type whoamiParamsSchema,
  type whoamiQuerySchema,
  type whoamiResponseSchema,
} from "@guia-la/contracts";

import { operations } from "./operations.gen";
import type { OperationId } from "./operations.gen";

export type { OperationId } from "./operations.gen";

export type Meta = z.infer<typeof metaSchema>;
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
/** The inner error object; the wire envelope wraps it as { error }. */
type ApiError = ErrorEnvelope["error"];

/**
 * Success keeps the envelope's data and meta, and whatever else the envelope
 * of that operation carries (`Extra`, none for most); failure keeps the inner
 * error.
 */
export type ApiResult<T, Extra extends object = object> =
  | ({ ok: true; data: T; meta: Meta } & Extra)
  | { ok: false; status: number; error: ApiError };

/** A paged answer: `next_cursor` names the page that follows, or is null on the last one. */
export type ApiPageResult<T> = ApiResult<T, { next_cursor: string | null }>;

export type GetMetaBuildData = z.infer<typeof buildResponseSchema>["data"];
export type GetDestinationData = z.infer<
  typeof destinationResponseSchema
>["data"];
export type ListPlacesData = z.infer<typeof placeListResponseSchema>["data"];
export type GetPlaceData = z.infer<typeof placeResponseSchema>["data"];
/** The default shape, or the provenance shape when the query sent provenance=1. */
export type GetNextBoatsData = z.infer<typeof boatNextResponseSchema>["data"];
export type ListBoatSchedulesData = z.infer<
  typeof boatScheduleListResponseSchema
>["data"];
export type GetBoatRouteData = z.infer<typeof boatRouteResponseSchema>["data"];
export type GetTidesData = z.infer<typeof tideResponseSchema>["data"];
export type ListLocalServicesData = z.infer<
  typeof localServiceListResponseSchema
>["data"];
export type GetLocalServiceData = z.infer<
  typeof localServiceResponseSchema
>["data"];
export type GetAdminWhoamiData = z.infer<typeof whoamiResponseSchema>["data"];
export type ListAdminPlacesData = z.infer<
  typeof adminPlaceListResponseSchema
>["data"];
export type CreateAdminPlaceData = z.infer<
  typeof adminPlaceResponseSchema
>["data"];
export type GetAdminPlaceData = z.infer<
  typeof adminPlaceResponseSchema
>["data"];
export type UpdateAdminPlaceData = z.infer<
  typeof adminPlaceResponseSchema
>["data"];
export type PublishAdminPlaceData = z.infer<
  typeof adminPlaceResponseSchema
>["data"];
export type UnpublishAdminPlaceData = z.infer<
  typeof adminPlaceResponseSchema
>["data"];
export type RegisterAdminMediaData = z.infer<
  typeof adminMediaResponseSchema
>["data"];
export type GetAdminCostData = z.infer<typeof adminCostResponseSchema>["data"];
export type ListAdminServicesData = z.infer<
  typeof adminServiceListResponseSchema
>["data"];
/** One service as an editor sees it: every write and read of a single service answers it. */
export type AdminServiceResultData = z.infer<
  typeof adminServiceResponseSchema
>["data"];

export type GetDestinationParams = z.input<typeof destinationParamsSchema>;
export type ListPlacesParams = z.input<typeof listPlacesParamsSchema>;
export type GetPlaceParams = z.input<typeof placeParamsSchema>;
export type GetNextBoatsParams = z.input<typeof boatParamsSchema>;
export type ListBoatSchedulesParams = z.input<
  typeof boatScheduleListParamsSchema
>;
export type GetBoatRouteParams = z.input<typeof boatRouteParamsSchema>;
export type GetTidesParams = z.input<typeof tideParamsSchema>;
export type ListLocalServicesParams = z.input<
  typeof listLocalServicesParamsSchema
>;
export type GetLocalServiceParams = z.input<typeof localServiceParamsSchema>;
export type GetAdminWhoamiParams = z.input<typeof whoamiParamsSchema>;
export type ListAdminPlacesParams = z.input<typeof adminPlaceListParamsSchema>;
export type CreateAdminPlaceParams = z.input<typeof adminPlaceListParamsSchema>;
export type GetAdminPlaceParams = z.input<typeof adminPlaceParamsSchema>;
export type UpdateAdminPlaceParams = z.input<typeof adminPlaceParamsSchema>;
export type PublishAdminPlaceParams = z.input<typeof adminPlaceParamsSchema>;
export type UnpublishAdminPlaceParams = z.input<typeof adminPlaceParamsSchema>;
export type RegisterAdminMediaParams = z.input<typeof adminPlaceParamsSchema>;
export type GetAdminCostParams = z.input<typeof adminCostParamsSchema>;
export type AdminServiceListParams = z.input<
  typeof adminServiceListParamsSchema
>;
export type AdminServiceParams = z.input<typeof adminServiceParamsSchema>;

/**
 * A write body, as the registry declares it: z.input of the operation's body
 * schema. A route that takes none has no body type.
 */
export type AdminPlaceCreateBody = z.input<typeof adminPlaceCreateBodySchema>;
export type AdminPlaceUpdateBody = z.input<typeof adminPlaceUpdateBodySchema>;
export type AdminPlaceVersionBody = z.input<typeof adminPlaceVersionBodySchema>;
export type AdminMediaCreateBody = z.input<typeof adminMediaCreateBodySchema>;
export type AdminServiceCreateBody = z.input<
  typeof adminServiceCreateBodySchema
>;
export type AdminServiceUpdateBody = z.input<
  typeof adminServiceUpdateBodySchema
>;

/**
 * A method takes a query argument exactly when the operation's registry entry
 * declares a query schema; the argument is that schema's input. An empty
 * strict object means the operation takes no query keys (they are a 400), so
 * its argument is an object nothing can go in.
 */
export type GetDestinationQuery = z.input<typeof destinationQuerySchema>;
export type ListPlacesQuery = z.input<typeof placeListQuerySchema>;
export type GetPlaceQuery = z.input<typeof placeQuerySchema>;
export type GetNextBoatsQuery = z.input<typeof boatQuerySchema>;
export type ListBoatSchedulesQuery = z.input<
  typeof boatScheduleListQuerySchema
>;
export type GetBoatRouteQuery = z.input<typeof boatRouteQuerySchema>;
export type GetTidesQuery = z.input<typeof tideQuerySchema>;
export type ListLocalServicesQuery = z.input<
  typeof localServiceListQuerySchema
>;
export type GetLocalServiceQuery = z.input<typeof localServiceQuerySchema>;
export type GetAdminWhoamiQuery = z.input<typeof whoamiQuerySchema>;
export type ListAdminPlacesQuery = z.input<typeof adminPlaceListQuerySchema>;
export type CreateAdminPlaceQuery = z.input<typeof adminPlaceQuerySchema>;
export type GetAdminPlaceQuery = z.input<typeof adminPlaceQuerySchema>;
export type UpdateAdminPlaceQuery = z.input<typeof adminPlaceQuerySchema>;
export type PublishAdminPlaceQuery = z.input<typeof adminPlaceQuerySchema>;
export type UnpublishAdminPlaceQuery = z.input<typeof adminPlaceQuerySchema>;
export type RegisterAdminMediaQuery = z.input<typeof adminPlaceQuerySchema>;
export type GetAdminCostQuery = z.input<typeof adminCostQuerySchema>;
export type ListAdminServicesQuery = z.input<
  typeof adminServiceListQuerySchema
>;
export type AdminServiceQuery = z.input<typeof adminServiceQuerySchema>;

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface ClientOptions {
  /** Origin and optional prefix, e.g. https://api.guia.la. */
  baseUrl: string;
  /**
   * Test/Worker transport; defaults to the global fetch. The client sends no
   * credential itself: a caller of the admin operation wraps this to add the
   * `Cf-Access-Jwt-Assertion` header.
   */
  fetch?: FetchLike;
}

export interface ApiClient {
  getMetaBuild(): Promise<ApiResult<GetMetaBuildData>>;
  getDestination(
    params: GetDestinationParams,
    query?: GetDestinationQuery,
  ): Promise<ApiResult<GetDestinationData>>;
  listPlaces(
    params: ListPlacesParams,
    query?: ListPlacesQuery,
  ): Promise<ApiResult<ListPlacesData>>;
  getPlace(
    params: GetPlaceParams,
    query?: GetPlaceQuery,
  ): Promise<ApiResult<GetPlaceData>>;
  getNextBoats(
    params: GetNextBoatsParams,
    query?: GetNextBoatsQuery,
  ): Promise<ApiResult<GetNextBoatsData>>;
  /** GET /v1/destinations/:slug/boats/schedules (08-3a). */
  listBoatSchedules(
    params: ListBoatSchedulesParams,
    query?: ListBoatSchedulesQuery,
  ): Promise<ApiResult<ListBoatSchedulesData>>;
  /** GET /v1/destinations/:slug/boats/routes/:routeId (08-3a). */
  getBoatRoute(
    params: GetBoatRouteParams,
    query?: GetBoatRouteQuery,
  ): Promise<ApiResult<GetBoatRouteData>>;
  getTides(
    params: GetTidesParams,
    query?: GetTidesQuery,
  ): Promise<ApiResult<GetTidesData>>;
  /** GET /v1/destinations/:slug/services (08-5): published, editorial entries; a contact only when consented and published. */
  listLocalServices(
    params: ListLocalServicesParams,
    query?: ListLocalServicesQuery,
  ): Promise<ApiResult<ListLocalServicesData>>;
  /** GET /v1/destinations/:slug/services/:serviceSlug: one published service, or 404. */
  getLocalService(
    params: GetLocalServiceParams,
    query?: GetLocalServiceQuery,
  ): Promise<ApiResult<GetLocalServiceData>>;
  /** GET /v1/admin/destinations/:slug/whoami (07-5): 401 without a token, 403 without a role. */
  getAdminWhoami(
    params: GetAdminWhoamiParams,
    query?: GetAdminWhoamiQuery,
  ): Promise<ApiResult<GetAdminWhoamiData>>;
  /**
   * GET /v1/admin/destinations/:slug/places (07-6a): one page of the drafts of
   * the destination in the path. Follow `next_cursor` with `query.cursor` until
   * it is null; a page can be shorter than its limit, or empty, and not be the last.
   */
  listAdminPlaces(
    params: ListAdminPlacesParams,
    query?: ListAdminPlacesQuery,
  ): Promise<ApiPageResult<ListAdminPlacesData>>;
  /** POST /v1/admin/destinations/:slug/places: the new draft. A slug taken is 409, an unknown category 422. */
  createAdminPlace(
    params: CreateAdminPlaceParams,
    body: AdminPlaceCreateBody,
    query?: CreateAdminPlaceQuery,
  ): Promise<ApiResult<CreateAdminPlaceData>>;
  /** GET /v1/admin/destinations/:slug/places/:placeId: a place of the destination in the path, or 404. */
  getAdminPlace(
    params: GetAdminPlaceParams,
    query?: GetAdminPlaceQuery,
  ): Promise<ApiResult<GetAdminPlaceData>>;
  /** PATCH /v1/admin/destinations/:slug/places/:placeId: the row after the patch. A stale version is 409. */
  updateAdminPlace(
    params: UpdateAdminPlaceParams,
    body: AdminPlaceUpdateBody,
    query?: UpdateAdminPlaceQuery,
  ): Promise<ApiResult<UpdateAdminPlaceData>>;
  /** POST .../places/:placeId/publish (07-6b): the published row. An editor may only publish their own. */
  publishAdminPlace(
    params: PublishAdminPlaceParams,
    body: AdminPlaceVersionBody,
    query?: PublishAdminPlaceQuery,
  ): Promise<ApiResult<PublishAdminPlaceData>>;
  /** POST .../places/:placeId/unpublish: the row back in draft, and gone from the public routes. */
  unpublishAdminPlace(
    params: UnpublishAdminPlaceParams,
    body: AdminPlaceVersionBody,
    query?: UnpublishAdminPlaceQuery,
  ): Promise<ApiResult<UnpublishAdminPlaceData>>;
  /** POST .../places/:placeId/media: the registered metadata, as a draft (no upload until 07-7). */
  registerAdminMedia(
    params: RegisterAdminMediaParams,
    body: AdminMediaCreateBody,
    query?: RegisterAdminMediaQuery,
  ): Promise<ApiResult<RegisterAdminMediaData>>;
  /** GET /v1/admin/destinations/:slug/cost (07-12): an admin's own destination cost report. */
  getAdminCost(
    params: GetAdminCostParams,
    query?: GetAdminCostQuery,
  ): Promise<ApiResult<GetAdminCostData>>;
  /** GET /v1/admin/destinations/:slug/services (08-5c): one page of every service, drafts included. */
  listAdminServices(
    params: AdminServiceListParams,
    query?: ListAdminServicesQuery,
  ): Promise<ApiPageResult<ListAdminServicesData>>;
  /** POST .../services: a new draft. A taken slug is 409; an unknown place or a published contact without consent 422. */
  createAdminService(
    params: AdminServiceListParams,
    body: AdminServiceCreateBody,
    query?: AdminServiceQuery,
  ): Promise<ApiResult<AdminServiceResultData>>;
  /** GET .../services/:serviceId: the stored service, contact and consent flags included. */
  getAdminService(
    params: AdminServiceParams,
    query?: AdminServiceQuery,
  ): Promise<ApiResult<AdminServiceResultData>>;
  /** PATCH .../services/:serviceId: the row after the patch. Withdrawing consent also stops publishing the contact. */
  updateAdminService(
    params: AdminServiceParams,
    body: AdminServiceUpdateBody,
    query?: AdminServiceQuery,
  ): Promise<ApiResult<AdminServiceResultData>>;
  /** POST .../services/:serviceId/publish: the creator's or an admin's. */
  publishAdminService(
    params: AdminServiceParams,
    body: AdminPlaceVersionBody,
    query?: AdminServiceQuery,
  ): Promise<ApiResult<AdminServiceResultData>>;
  /** POST .../services/:serviceId/unpublish: back to draft, and gone from the public routes. */
  unpublishAdminService(
    params: AdminServiceParams,
    body: AdminPlaceVersionBody,
    query?: AdminServiceQuery,
  ): Promise<ApiResult<AdminServiceResultData>>;
}

const INVALID_BODY = "invalid response body";
const NETWORK_ERROR = "network error";

/**
 * A failure the wire could not describe: the catalog's `internal_error`, a
 * developer-English message, and no request id ("unknown").
 */
function failure(status: number, message: string): ApiResult<never> {
  return {
    ok: false,
    status,
    error: errorEnvelopeSchema.shape.error.parse({
      code: "internal_error",
      reason: "internal_error",
      message,
      requestId: "unknown",
    }),
  };
}

/** The parsed JSON body; undefined when there is none or it is not JSON. */
async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The encoded path parameter; "", "." and ".." would change the route. */
function pathValue(
  id: OperationId,
  name: string,
  value: string | undefined,
): string {
  if (value === undefined) {
    throw new TypeError(`missing path parameter ${name} for ${id}`);
  }
  if (value === "" || value === "." || value === "..") {
    throw new TypeError(`unsafe path parameter ${name} for ${id}`);
  }
  return encodeURIComponent(value);
}

export function createClient(options: ClientOptions): ApiClient {
  const fetchImpl: FetchLike = options.fetch ?? fetch;
  let baseEnd = options.baseUrl.length;
  while (baseEnd > 0 && options.baseUrl[baseEnd - 1] === "/") baseEnd -= 1;
  const baseUrl = options.baseUrl.slice(0, baseEnd);

  async function call<Data, Extra extends object = object>(
    id: OperationId,
    params: Record<string, string>,
    query: Record<string, string | undefined>,
    payload?: unknown,
  ): Promise<ApiResult<Data, Extra>> {
    const operation = operations[id];
    const path = operation.path.replace(
      /\{([^}]+)\}/g,
      (_match, name: string) => pathValue(id, name, params[name]),
    );
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) search.set(key, value);
    }
    const queryString = search.toString();

    const init: RequestInit = {
      method: operation.method,
      headers: { accept: "application/json" },
    };
    // A write is JSON: the type the route requires, and the body as text.
    if (operation.body) {
      init.headers = { ...init.headers, "content-type": "application/json" };
      init.body = JSON.stringify(payload);
    }

    let response: Response;
    try {
      response = await fetchImpl(
        baseUrl + path + (queryString === "" ? "" : "?" + queryString),
        init,
      );
    } catch {
      return failure(0, NETWORK_ERROR);
    }

    let body: unknown;
    try {
      body = await readBody(response);
    } catch {
      return failure(response.status, INVALID_BODY);
    }

    if (!response.ok) {
      const error = errorEnvelopeSchema.safeParse(body);
      return error.success
        ? { ok: false, status: response.status, error: error.data.error }
        : failure(response.status, INVALID_BODY);
    }

    const result = (OPERATIONS[id].response as z.ZodType).safeParse(body);
    if (!result.success) return failure(response.status, INVALID_BODY);
    // What the envelope carries beside data and meta (a page's next_cursor)
    // is kept under its own wire name.
    const { data, meta, ...rest } = result.data as {
      data: Data;
      meta: Meta;
    } & Extra;
    return { ok: true, data, meta, ...rest };
  }

  return {
    getMetaBuild: () => call<GetMetaBuildData>("getMetaBuild", {}, {}),
    getDestination: (params, query = {}) =>
      call<GetDestinationData>("getDestination", params, query),
    listPlaces: (params, query = {}) =>
      call<ListPlacesData>("listPlaces", params, query),
    getPlace: (params, query = {}) =>
      call<GetPlaceData>("getPlace", params, query),
    getNextBoats: (params, query = {}) =>
      call<GetNextBoatsData>("getNextBoats", params, query),
    listBoatSchedules: (params, query = {}) =>
      call<ListBoatSchedulesData>("listBoatSchedules", params, query),
    getBoatRoute: (params, query = {}) =>
      call<GetBoatRouteData>("getBoatRoute", params, query),
    getTides: (params, query = {}) =>
      call<GetTidesData>("getTides", params, query),
    listLocalServices: (params, query = {}) =>
      call<ListLocalServicesData>("listLocalServices", params, query),
    getLocalService: (params, query = {}) =>
      call<GetLocalServiceData>("getLocalService", params, query),
    getAdminWhoami: (params, query = {}) =>
      call<GetAdminWhoamiData>("getAdminWhoami", params, query),
    listAdminPlaces: (params, query = {}) =>
      call<ListAdminPlacesData, { next_cursor: string | null }>(
        "listAdminPlaces",
        params,
        query,
      ),
    createAdminPlace: (params, body, query = {}) =>
      call<CreateAdminPlaceData>("createAdminPlace", params, query, body),
    getAdminPlace: (params, query = {}) =>
      call<GetAdminPlaceData>("getAdminPlace", params, query),
    updateAdminPlace: (params, body, query = {}) =>
      call<UpdateAdminPlaceData>("updateAdminPlace", params, query, body),
    publishAdminPlace: (params, body, query = {}) =>
      call<PublishAdminPlaceData>("publishAdminPlace", params, query, body),
    unpublishAdminPlace: (params, body, query = {}) =>
      call<UnpublishAdminPlaceData>("unpublishAdminPlace", params, query, body),
    registerAdminMedia: (params, body, query = {}) =>
      call<RegisterAdminMediaData>("registerAdminMedia", params, query, body),
    getAdminCost: (params, query = {}) =>
      call<GetAdminCostData>("getAdminCost", params, query),
    listAdminServices: (params, query = {}) =>
      call<ListAdminServicesData, { next_cursor: string | null }>(
        "listAdminServices",
        params,
        query,
      ),
    createAdminService: (params, body, query = {}) =>
      call<AdminServiceResultData>("createAdminService", params, query, body),
    getAdminService: (params, query = {}) =>
      call<AdminServiceResultData>("getAdminService", params, query),
    updateAdminService: (params, body, query = {}) =>
      call<AdminServiceResultData>("updateAdminService", params, query, body),
    publishAdminService: (params, body, query = {}) =>
      call<AdminServiceResultData>("publishAdminService", params, query, body),
    unpublishAdminService: (params, body, query = {}) =>
      call<AdminServiceResultData>(
        "unpublishAdminService",
        params,
        query,
        body,
      ),
  };
}
