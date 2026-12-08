// Typed client for the public guia.la API (07-4d). Types come from the zod
// contracts; runtime paths/methods come from operations.gen.ts, which is
// generated from the OpenAPI document. No HTTP library: the injected fetch
// (global by default) is the only transport. Every body is validated against
// a contract schema before it becomes a result.
import type { z } from "zod";
import {
  OPERATIONS,
  errorEnvelopeSchema,
  type boatParamsSchema,
  type boatQuerySchema,
  type boatResponseSchema,
  type buildResponseSchema,
  type destinationParamsSchema,
  type destinationQuerySchema,
  type destinationResponseSchema,
  type listPlacesParamsSchema,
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

/** Success keeps the envelope's data and meta; failure keeps the inner error. */
export type ApiResult<T> =
  | { ok: true; data: T; meta: Meta }
  | { ok: false; status: number; error: ApiError };

export type GetMetaBuildData = z.infer<typeof buildResponseSchema>["data"];
export type GetDestinationData = z.infer<
  typeof destinationResponseSchema
>["data"];
export type ListPlacesData = z.infer<typeof placeListResponseSchema>["data"];
export type GetPlaceData = z.infer<typeof placeResponseSchema>["data"];
export type GetNextBoatsData = z.infer<typeof boatResponseSchema>["data"];
export type GetTidesData = z.infer<typeof tideResponseSchema>["data"];
export type GetAdminWhoamiData = z.infer<typeof whoamiResponseSchema>["data"];

export type GetDestinationParams = z.input<typeof destinationParamsSchema>;
export type ListPlacesParams = z.input<typeof listPlacesParamsSchema>;
export type GetPlaceParams = z.input<typeof placeParamsSchema>;
export type GetNextBoatsParams = z.input<typeof boatParamsSchema>;
export type GetTidesParams = z.input<typeof tideParamsSchema>;
export type GetAdminWhoamiParams = z.input<typeof whoamiParamsSchema>;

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
export type GetTidesQuery = z.input<typeof tideQuerySchema>;
export type GetAdminWhoamiQuery = z.input<typeof whoamiQuerySchema>;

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
  getTides(
    params: GetTidesParams,
    query?: GetTidesQuery,
  ): Promise<ApiResult<GetTidesData>>;
  /** GET /v1/admin/destinations/:slug/whoami (07-5): 401 without a token, 403 without a role. */
  getAdminWhoami(
    params: GetAdminWhoamiParams,
    query?: GetAdminWhoamiQuery,
  ): Promise<ApiResult<GetAdminWhoamiData>>;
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

  async function call<Data>(
    id: OperationId,
    params: Record<string, string>,
    query: Record<string, string | undefined>,
  ): Promise<ApiResult<Data>> {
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

    let response: Response;
    try {
      response = await fetchImpl(
        baseUrl + path + (queryString === "" ? "" : "?" + queryString),
        { method: operation.method, headers: { accept: "application/json" } },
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
    const envelope = result.data as { data: Data; meta: Meta };
    return { ok: true, data: envelope.data, meta: envelope.meta };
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
    getTides: (params, query = {}) =>
      call<GetTidesData>("getTides", params, query),
    getAdminWhoami: (params, query = {}) =>
      call<GetAdminWhoamiData>("getAdminWhoami", params, query),
  };
}
