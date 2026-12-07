// Typed client for the public guia.la API (07-4d). Types come from the zod
// contracts; runtime paths/methods come from operations.gen.ts, which is
// generated from packages/contracts/openapi.json. No HTTP library: the
// injected fetch (global by default) is the only transport.
import type { z } from "zod";
import type {
  boatParamsSchema,
  boatQuerySchema,
  boatResponseSchema,
  buildResponseSchema,
  destinationParamsSchema,
  destinationResponseSchema,
  errorEnvelopeSchema,
  listPlacesParamsSchema,
  metaSchema,
  placeListQuerySchema,
  placeListResponseSchema,
  placeParamsSchema,
  placeQuerySchema,
  placeResponseSchema,
  tideParamsSchema,
  tideResponseSchema,
} from "@guia-la/contracts";

export type { OperationId } from "./operations.gen";

export type Meta = z.infer<typeof metaSchema>;
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

/** Success keeps the envelope's data and meta; failure keeps the error body. */
export type ApiResult<T> =
  | { ok: true; data: T; meta: Meta }
  | { ok: false; status: number; error: ErrorEnvelope };

export type GetMetaBuildData = z.infer<typeof buildResponseSchema>["data"];
export type GetDestinationData = z.infer<
  typeof destinationResponseSchema
>["data"];
export type ListPlacesData = z.infer<typeof placeListResponseSchema>["data"];
export type GetPlaceData = z.infer<typeof placeResponseSchema>["data"];
export type GetNextBoatsData = z.infer<typeof boatResponseSchema>["data"];
export type GetTidesData = z.infer<typeof tideResponseSchema>["data"];

export type GetDestinationParams = z.input<typeof destinationParamsSchema>;
export type ListPlacesParams = z.input<typeof listPlacesParamsSchema>;
export type GetPlaceParams = z.input<typeof placeParamsSchema>;
export type GetNextBoatsParams = z.input<typeof boatParamsSchema>;
export type GetTidesParams = z.input<typeof tideParamsSchema>;

export type ListPlacesQuery = z.input<typeof placeListQuerySchema>;
export type GetPlaceQuery = z.input<typeof placeQuerySchema>;
export type GetNextBoatsQuery = z.input<typeof boatQuerySchema>;

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface ClientOptions {
  /** Origin and optional prefix, e.g. https://api.guia.la. */
  baseUrl: string;
  /** Test/Worker transport; defaults to the global fetch. */
  fetch?: FetchLike;
}

export interface ApiClient {
  getMetaBuild(): Promise<ApiResult<GetMetaBuildData>>;
  getDestination(
    params: GetDestinationParams,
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
  getTides(params: GetTidesParams): Promise<ApiResult<GetTidesData>>;
}

// RED stub (07-4d): the transport lands with the green commit.
export function createClient(options: ClientOptions): ApiClient {
  void options;
  return {} as ApiClient;
}
