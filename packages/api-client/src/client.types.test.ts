// Type-drift guard (07-4d): the client's methods and types must stay exactly
// on top of the hand-referenced contracts and the generated operation ids.
// `pnpm typecheck` fails on any drift; the runtime check fails when a method
// disappears from the object the client returns.
import type { z } from "zod";
import { OPERATIONS } from "@guia-la/contracts";
import type { Operation } from "@guia-la/contracts";
import type {
  adminCostParamsSchema,
  adminCostQuerySchema,
  adminCostResponseSchema,
  adminPlaceCreateBodySchema,
  adminPlaceListParamsSchema,
  adminPlaceListQuerySchema,
  adminPlaceListResponseSchema,
  adminPlaceParamsSchema,
  adminPlaceQuerySchema,
  adminPlaceResponseSchema,
  adminPlaceUpdateBodySchema,
  boatParamsSchema,
  boatQuerySchema,
  boatNextResponseSchema,
  buildResponseSchema,
  destinationParamsSchema,
  destinationResponseSchema,
  listPlacesParamsSchema,
  placeListQuerySchema,
  placeListResponseSchema,
  placeParamsSchema,
  placeQuerySchema,
  placeResponseSchema,
  tideParamsSchema,
  tideResponseSchema,
  whoamiParamsSchema,
  whoamiQuerySchema,
  whoamiResponseSchema,
} from "@guia-la/contracts";
import { describe, expect, expectTypeOf, it } from "vitest";

import { createClient } from "./client";
import type {
  AdminPlaceCreateBody,
  AdminPlaceUpdateBody,
  ApiClient,
  ApiResult,
  CreateAdminPlaceData,
  CreateAdminPlaceParams,
  CreateAdminPlaceQuery,
  GetAdminCostData,
  GetAdminCostParams,
  GetAdminCostQuery,
  GetAdminPlaceData,
  GetAdminPlaceParams,
  GetAdminPlaceQuery,
  GetAdminWhoamiData,
  GetAdminWhoamiParams,
  GetAdminWhoamiQuery,
  GetDestinationData,
  GetDestinationParams,
  GetDestinationQuery,
  GetMetaBuildData,
  ListAdminPlacesData,
  ListAdminPlacesParams,
  ListAdminPlacesQuery,
  ListPlacesData,
  ListPlacesParams,
  ListPlacesQuery,
  Meta,
  UpdateAdminPlaceData,
  UpdateAdminPlaceParams,
  UpdateAdminPlaceQuery,
} from "./client";
import { operations } from "./operations.gen";
import type { OperationId } from "./operations.gen";

type HandWrittenIds =
  | "getMetaBuild"
  | "getDestination"
  | "listPlaces"
  | "getPlace"
  | "getNextBoats"
  | "listBoatSchedules"
  | "getBoatRoute"
  | "getTides"
  | "listLocalServices"
  | "getLocalService"
  | "getAdminWhoami"
  | "listAdminPlaces"
  | "createAdminPlace"
  | "getAdminPlace"
  | "updateAdminPlace"
  | "publishAdminPlace"
  | "unpublishAdminPlace"
  | "registerAdminMedia"
  | "getAdminCost"
  | "listAdminServices"
  | "createAdminService"
  | "getAdminService"
  | "updateAdminService"
  | "publishAdminService"
  | "unpublishAdminService";

type Success<T> = Extract<T, { ok: true }>;
type DataOf<K extends keyof ApiClient> = Success<
  Awaited<ReturnType<ApiClient[K]>>
>["data"];
type ParamsOf<K extends keyof ApiClient> = Parameters<ApiClient[K]>[0];
type QueryOf<K extends keyof ApiClient> = Parameters<ApiClient[K]>[1];
/** The body a write takes (its second argument); a read has none. */
type BodyOf<K extends keyof ApiClient> =
  Parameters<ApiClient[K]> extends [
    params: unknown,
    body: infer B,
    ...rest: unknown[],
  ]
    ? B
    : never;

/**
 * Exact type equality: an optional against a required tuple element, or an
 * extra element, makes it `false`.
 */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

/**
 * The path-params argument the registry asks for: z.input of a zod object,
 * and no argument at all when the operation declares none.
 */
type ParamsArg<S> = S extends z.ZodObject ? [params: z.input<S>] : [];

/**
 * The query argument the registry asks for: an optional z.input of a zod
 * object, and no argument at all when the operation declares none.
 */
type QueryArg<S> = S extends z.ZodObject ? [query?: z.input<S>] : [];

/** The body schema an operation declares, or undefined when it takes none. */
type BodySchema<O> = O extends { readonly body: z.ZodType }
  ? O["body"]
  : undefined;

/**
 * The body argument the registry asks for: z.input of the operation's body
 * schema, and no argument at all when the operation declares none.
 */
type BodyArg<S> = S extends z.ZodType ? [body: z.input<S>] : [];

/**
 * The complete argument tuple the registry asks for, per operation: the
 * params, then the body of a write, then the query when the operation
 * declares a query schema. Derived over the operation ids, so nothing here
 * lists them. `-readonly` because OPERATIONS is `as const`: a mapping over
 * its keys would otherwise make every property readonly, as its are.
 */
type ArgsFromRegistry = {
  -readonly [K in keyof typeof OPERATIONS]: [
    ...ParamsArg<(typeof OPERATIONS)[K]["params"]>,
    ...BodyArg<BodySchema<(typeof OPERATIONS)[K]>>,
    ...QueryArg<(typeof OPERATIONS)[K]["query"]>,
  ];
};

/** A client shape: every property a callable method. */
type ClientLike<C> = { [K in keyof C]: (...args: never[]) => unknown };

/**
 * The complete argument tuple each method of `C` really takes. `Parameters`
 * keeps every element with its optionality: nothing is normalised away.
 */
type ArgsFromClient<C extends ClientLike<C>> = {
  [K in keyof C]: Parameters<C[K]>;
};

/** `true` when every method of `C` takes exactly the tuple the registry asks for. */
type MatchesRegistry<C extends ClientLike<C>> = Equal<
  ArgsFromClient<C>,
  ArgsFromRegistry
>;

/** Drift: getMetaBuild takes a query although its operation declares none. */
type UndeclaredQuery = Omit<ApiClient, "getMetaBuild"> & {
  getMetaBuild(query?: { debug: string }): Promise<ApiResult<GetMetaBuildData>>;
};

/** Drift: getDestination's query is required. */
type RequiredQuery = Omit<ApiClient, "getDestination"> & {
  getDestination(
    params: GetDestinationParams,
    query: GetDestinationQuery,
  ): Promise<ApiResult<GetDestinationData>>;
};

/** Drift: listPlaces takes a third argument. */
type ExtraArgument = Omit<ApiClient, "listPlaces"> & {
  listPlaces(
    params: ListPlacesParams,
    query?: ListPlacesQuery,
    extra?: { debug: string },
  ): Promise<ApiResult<ListPlacesData>>;
};

/** Drift (07-6a): createAdminPlace takes no body. */
type MissingBody = Omit<ApiClient, "createAdminPlace"> & {
  createAdminPlace(
    params: CreateAdminPlaceParams,
    query?: CreateAdminPlaceQuery,
  ): Promise<ApiResult<CreateAdminPlaceData>>;
};

/** Drift (07-6a): a read takes a body although its operation declares none. */
type UndeclaredBody = Omit<ApiClient, "getAdminPlace"> & {
  getAdminPlace(
    params: GetAdminPlaceParams,
    query?: GetAdminPlaceQuery,
    body?: AdminPlaceCreateBody,
  ): Promise<ApiResult<GetAdminPlaceData>>;
};

const client = createClient({
  baseUrl: "https://example.invalid",
  fetch: async () => new Response("{}"),
});

describe("client type drift", () => {
  it("covers exactly the hand-written operation ids", () => {
    expectTypeOf<keyof typeof operations>().toEqualTypeOf<HandWrittenIds>();
    expectTypeOf<OperationId>().toEqualTypeOf<HandWrittenIds>();
    expect(Object.keys(operations).sort()).toEqual([
      "createAdminPlace",
      "createAdminService",
      "getAdminCost",
      "getAdminPlace",
      "getAdminService",
      "getAdminWhoami",
      "getBoatRoute",
      "getDestination",
      "getLocalService",
      "getMetaBuild",
      "getNextBoats",
      "getPlace",
      "getTides",
      "listAdminPlaces",
      "listAdminServices",
      "listBoatSchedules",
      "listLocalServices",
      "listPlaces",
      "publishAdminPlace",
      "publishAdminService",
      "registerAdminMedia",
      "unpublishAdminPlace",
      "unpublishAdminService",
      "updateAdminPlace",
      "updateAdminService",
    ] satisfies HandWrittenIds[]);
  });

  it("the admin operations are the only secured ones, each with its own error statuses", () => {
    const registry = OPERATIONS as Record<string, Operation | undefined>;
    const secured = (Object.entries(OPERATIONS) as [string, Operation][])
      .filter(([, operation]) => operation.security !== undefined)
      .map(([id]) => id);
    expect(secured).toEqual([
      "getAdminWhoami",
      "listAdminPlaces",
      "createAdminPlace",
      "getAdminPlace",
      "updateAdminPlace",
      "publishAdminPlace",
      "unpublishAdminPlace",
      "registerAdminMedia",
      "listAdminServices",
      "createAdminService",
      "getAdminService",
      "updateAdminService",
      "publishAdminService",
      "unpublishAdminService",
      "getAdminCost",
    ]);
    for (const id of secured) {
      expect(registry[id]?.security, id).toBe("cfAccess");
    }
    expect(OPERATIONS.getAdminWhoami.errors).toEqual([400, 401, 403, 500]);
  });

  it("exposes one callable method per operation", () => {
    for (const id of Object.keys(operations) as OperationId[]) {
      expect(typeof client[id], id).toBe("function");
    }
  });

  it("lists the admin operation beside the public ones", () => {
    expect(Object.keys(operations)).toContain("getAdminWhoami");
  });

  it("types every method's data with its response schema", () => {
    expectTypeOf<DataOf<"getMetaBuild">>().toEqualTypeOf<
      z.infer<typeof buildResponseSchema>["data"]
    >();
    expectTypeOf<DataOf<"getDestination">>().toEqualTypeOf<
      z.infer<typeof destinationResponseSchema>["data"]
    >();
    expectTypeOf<DataOf<"listPlaces">>().toEqualTypeOf<
      z.infer<typeof placeListResponseSchema>["data"]
    >();
    expectTypeOf<DataOf<"getPlace">>().toEqualTypeOf<
      z.infer<typeof placeResponseSchema>["data"]
    >();
    expectTypeOf<DataOf<"getNextBoats">>().toEqualTypeOf<
      z.infer<typeof boatNextResponseSchema>["data"]
    >();
    expectTypeOf<DataOf<"getTides">>().toEqualTypeOf<
      z.infer<typeof tideResponseSchema>["data"]
    >();
    expectTypeOf<DataOf<"getAdminWhoami">>().toEqualTypeOf<
      z.infer<typeof whoamiResponseSchema>["data"]
    >();
    expectTypeOf<GetAdminWhoamiData>().toEqualTypeOf<
      z.infer<typeof whoamiResponseSchema>["data"]
    >();
    // 07-12: the cost report.
    expectTypeOf<DataOf<"getAdminCost">>().toEqualTypeOf<
      z.infer<typeof adminCostResponseSchema>["data"]
    >();
    expectTypeOf<GetAdminCostData>().toEqualTypeOf<
      z.infer<typeof adminCostResponseSchema>["data"]
    >();
    // 07-6a: the admin place routes.
    expectTypeOf<DataOf<"listAdminPlaces">>().toEqualTypeOf<
      z.infer<typeof adminPlaceListResponseSchema>["data"]
    >();
    expectTypeOf<ListAdminPlacesData>().toEqualTypeOf<
      z.infer<typeof adminPlaceListResponseSchema>["data"]
    >();
    // Round 2: the draft list is a page, and its cursor reaches the caller
    // under the response schema's own name and type.
    type Listed = Success<Awaited<ReturnType<ApiClient["listAdminPlaces"]>>>;
    expectTypeOf<Listed["next_cursor"]>().toEqualTypeOf<
      z.infer<typeof adminPlaceListResponseSchema>["next_cursor"]
    >();
    // The whole page answer, key by key.
    expectTypeOf<Listed["ok"]>().toEqualTypeOf<true>();
    expectTypeOf<Listed["data"]>().toEqualTypeOf<ListAdminPlacesData>();
    expectTypeOf<Listed["meta"]>().toEqualTypeOf<Meta>();
    expectTypeOf<Listed["next_cursor"]>().toEqualTypeOf<string | null>();
    expectTypeOf<keyof Listed>().toEqualTypeOf<
      "ok" | "data" | "meta" | "next_cursor"
    >();
    // No other answer grew a cursor.
    type Read = Success<Awaited<ReturnType<ApiClient["getAdminPlace"]>>>;
    expectTypeOf<keyof Read>().toEqualTypeOf<"ok" | "data" | "meta">();
    // The three single-place answers share one schema.
    expectTypeOf<CreateAdminPlaceData>().toEqualTypeOf<
      z.infer<typeof adminPlaceResponseSchema>["data"]
    >();
    expectTypeOf<GetAdminPlaceData>().toEqualTypeOf<CreateAdminPlaceData>();
    expectTypeOf<UpdateAdminPlaceData>().toEqualTypeOf<CreateAdminPlaceData>();
  });

  it("keeps each data type on the OPERATIONS response schema too", () => {
    expectTypeOf<DataOf<"getMetaBuild">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getMetaBuild.response>["data"]
    >();
    expectTypeOf<DataOf<"getDestination">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getDestination.response>["data"]
    >();
    expectTypeOf<DataOf<"listPlaces">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.listPlaces.response>["data"]
    >();
    expectTypeOf<DataOf<"getPlace">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getPlace.response>["data"]
    >();
    expectTypeOf<DataOf<"getNextBoats">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getNextBoats.response>["data"]
    >();
    expectTypeOf<DataOf<"getTides">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getTides.response>["data"]
    >();
    expectTypeOf<DataOf<"getBoatRoute">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getBoatRoute.response>["data"]
    >();
    expectTypeOf<DataOf<"listBoatSchedules">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.listBoatSchedules.response>["data"]
    >();
    expectTypeOf<DataOf<"getAdminWhoami">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getAdminWhoami.response>["data"]
    >();
    expectTypeOf<DataOf<"getAdminCost">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getAdminCost.response>["data"]
    >();
    expectTypeOf<DataOf<"listAdminPlaces">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.listAdminPlaces.response>["data"]
    >();
    expectTypeOf<DataOf<"createAdminPlace">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.createAdminPlace.response>["data"]
    >();
    expectTypeOf<DataOf<"getAdminPlace">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.getAdminPlace.response>["data"]
    >();
    expectTypeOf<DataOf<"updateAdminPlace">>().toEqualTypeOf<
      z.infer<typeof OPERATIONS.updateAdminPlace.response>["data"]
    >();
  });

  it("types params and queries from z.input of the contract schemas", () => {
    expectTypeOf<ParamsOf<"getDestination">>().toEqualTypeOf<
      z.input<typeof destinationParamsSchema>
    >();
    expectTypeOf<ParamsOf<"listPlaces">>().toEqualTypeOf<
      z.input<typeof listPlacesParamsSchema>
    >();
    expectTypeOf<ParamsOf<"getPlace">>().toEqualTypeOf<
      z.input<typeof placeParamsSchema>
    >();
    expectTypeOf<ParamsOf<"getNextBoats">>().toEqualTypeOf<
      z.input<typeof boatParamsSchema>
    >();
    expectTypeOf<ParamsOf<"getTides">>().toEqualTypeOf<
      z.input<typeof tideParamsSchema>
    >();
    expectTypeOf<ParamsOf<"getAdminWhoami">>().toEqualTypeOf<
      z.input<typeof whoamiParamsSchema>
    >();
    expectTypeOf<GetAdminWhoamiParams>().toEqualTypeOf<
      z.input<typeof whoamiParamsSchema>
    >();
    expectTypeOf<ParamsOf<"getAdminCost">>().toEqualTypeOf<
      z.input<typeof adminCostParamsSchema>
    >();
    expectTypeOf<GetAdminCostParams>().toEqualTypeOf<
      z.input<typeof adminCostParamsSchema>
    >();

    expectTypeOf<QueryOf<"listPlaces">>().toEqualTypeOf<
      z.input<typeof placeListQuerySchema> | undefined
    >();
    expectTypeOf<QueryOf<"getPlace">>().toEqualTypeOf<
      z.input<typeof placeQuerySchema> | undefined
    >();
    expectTypeOf<QueryOf<"getNextBoats">>().toEqualTypeOf<
      z.input<typeof boatQuerySchema> | undefined
    >();
    expectTypeOf<QueryOf<"getAdminWhoami">>().toEqualTypeOf<
      z.input<typeof whoamiQuerySchema> | undefined
    >();
    expectTypeOf<GetAdminWhoamiQuery>().toEqualTypeOf<
      z.input<typeof whoamiQuerySchema>
    >();
    expectTypeOf<QueryOf<"getAdminCost">>().toEqualTypeOf<
      z.input<typeof adminCostQuerySchema> | undefined
    >();
    expectTypeOf<GetAdminCostQuery>().toEqualTypeOf<
      z.input<typeof adminCostQuerySchema>
    >();
    // 07-6a: the admin place routes take the slug, and a place its UUID.
    expectTypeOf<ParamsOf<"listAdminPlaces">>().toEqualTypeOf<
      z.input<typeof adminPlaceListParamsSchema>
    >();
    expectTypeOf<ParamsOf<"createAdminPlace">>().toEqualTypeOf<
      z.input<typeof adminPlaceListParamsSchema>
    >();
    expectTypeOf<GetAdminPlaceParams>().toEqualTypeOf<{
      slug: string;
      placeId: string;
    }>();
    expectTypeOf<ParamsOf<"updateAdminPlace">>().toEqualTypeOf<
      z.input<typeof adminPlaceParamsSchema>
    >();
    expectTypeOf<CreateAdminPlaceParams>().toEqualTypeOf<
      z.input<typeof adminPlaceListParamsSchema>
    >();
    expectTypeOf<ListAdminPlacesParams>().toEqualTypeOf<
      z.input<typeof adminPlaceListParamsSchema>
    >();
    expectTypeOf<UpdateAdminPlaceParams>().toEqualTypeOf<
      z.input<typeof adminPlaceParamsSchema>
    >();
    expectTypeOf<QueryOf<"listAdminPlaces">>().toEqualTypeOf<
      z.input<typeof adminPlaceListQuerySchema> | undefined
    >();
    expectTypeOf<QueryOf<"getAdminPlace">>().toEqualTypeOf<
      z.input<typeof adminPlaceQuerySchema> | undefined
    >();
    // A write's second argument is its body; its query is the third.
    expectTypeOf<
      QueryOf<"createAdminPlace">
    >().toEqualTypeOf<AdminPlaceCreateBody>();
    expectTypeOf<Parameters<ApiClient["createAdminPlace"]>[2]>().toEqualTypeOf<
      z.input<typeof adminPlaceQuerySchema> | undefined
    >();
    expectTypeOf<Parameters<ApiClient["updateAdminPlace"]>[2]>().toEqualTypeOf<
      z.input<typeof adminPlaceQuerySchema> | undefined
    >();
    expectTypeOf<ListAdminPlacesQuery>().toEqualTypeOf<
      z.input<typeof adminPlaceListQuerySchema>
    >();
    expectTypeOf<CreateAdminPlaceQuery>().toEqualTypeOf<
      z.input<typeof adminPlaceQuerySchema>
    >();
    expectTypeOf<GetAdminPlaceQuery>().toEqualTypeOf<
      z.input<typeof adminPlaceQuerySchema>
    >();
    expectTypeOf<UpdateAdminPlaceQuery>().toEqualTypeOf<
      z.input<typeof adminPlaceQuerySchema>
    >();
  });

  it("types each write's body from z.input of its registry body schema", () => {
    expectTypeOf<BodyOf<"createAdminPlace">>().toEqualTypeOf<
      z.input<typeof adminPlaceCreateBodySchema>
    >();
    // The registry's own entry, not the exported name, is what the client
    // types the body from.
    expectTypeOf<AdminPlaceCreateBody>().toEqualTypeOf<
      z.input<(typeof OPERATIONS)["createAdminPlace"]["body"]>
    >();
    expectTypeOf<BodyOf<"updateAdminPlace">>().toEqualTypeOf<
      z.input<typeof adminPlaceUpdateBodySchema>
    >();
    expectTypeOf<AdminPlaceUpdateBody>().toEqualTypeOf<
      z.input<(typeof OPERATIONS)["updateAdminPlace"]["body"]>
    >();
    // The version the editor holds is part of the patch, and required.
    expectTypeOf<AdminPlaceUpdateBody["version"]>().toEqualTypeOf<number>();
    // A read takes no body.
    expectTypeOf<BodyOf<"listAdminPlaces">>().toEqualTypeOf<never>();
    expectTypeOf<BodyOf<"getAdminPlace">>().toEqualTypeOf<never>();
  });

  it("requires both path params for getPlace", () => {
    expectTypeOf<ParamsOf<"getPlace">>().toEqualTypeOf<{
      slug: string;
      placeSlug: string;
    }>();
  });

  it("returns the success or error envelope, never a bare body", () => {
    expectTypeOf<Awaited<ReturnType<ApiClient["getTides"]>>>().toEqualTypeOf<
      ApiResult<DataOf<"getTides">>
    >();
  });

  it("takes exactly the argument tuple the registry asks for", () => {
    type ClientKeys = keyof ArgsFromClient<ApiClient>;
    type RegistryKeys = keyof ArgsFromRegistry;
    expectTypeOf<ClientKeys>().toEqualTypeOf<RegistryKeys>();
    expectTypeOf<MatchesRegistry<ApiClient>>().toEqualTypeOf<true>();
  });

  // Drift tests. Each drifted client above differs from ApiClient in one
  // method, so each assertion must not compile: `pnpm typecheck` fails on an
  // unused directive when the guard lets the difference through.

  it("rejects a query argument the registry does not declare", () => {
    // @ts-expect-error getMetaBuild takes a query here; the registry's tuple is empty
    expectTypeOf<MatchesRegistry<UndeclaredQuery>>().toEqualTypeOf<true>();
  });

  it("rejects a query argument the registry declares as optional but the client requires", () => {
    // @ts-expect-error getDestination's query is required here; the registry's is optional
    expectTypeOf<MatchesRegistry<RequiredQuery>>().toEqualTypeOf<true>();
  });

  it("rejects an argument after the query", () => {
    // @ts-expect-error listPlaces takes a third argument here; the registry's tuple ends at the query
    expectTypeOf<MatchesRegistry<ExtraArgument>>().toEqualTypeOf<true>();
  });

  it("rejects a write whose body argument is missing", () => {
    // @ts-expect-error createAdminPlace takes no body here; the registry's tuple has one
    expectTypeOf<MatchesRegistry<MissingBody>>().toEqualTypeOf<true>();
  });

  it("rejects a body argument the registry does not declare", () => {
    // @ts-expect-error getAdminPlace takes a body here; the registry's tuple ends at the query
    expectTypeOf<MatchesRegistry<UndeclaredBody>>().toEqualTypeOf<true>();
  });
});
