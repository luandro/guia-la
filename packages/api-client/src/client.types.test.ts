// Type-drift guard (07-4d): the client's methods and types must stay exactly
// on top of the hand-referenced contracts and the generated operation ids.
// `pnpm typecheck` fails on any drift; the runtime check fails when a method
// disappears from the object the client returns.
import type { z } from "zod";
import { OPERATIONS } from "@guia-la/contracts";
import type {
  boatParamsSchema,
  boatQuerySchema,
  boatResponseSchema,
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
} from "@guia-la/contracts";
import { describe, expect, expectTypeOf, it } from "vitest";

import { createClient } from "./client";
import type { ApiClient, ApiResult } from "./client";
import { operations } from "./operations.gen";
import type { OperationId } from "./operations.gen";

type HandWrittenIds =
  | "getMetaBuild"
  | "getDestination"
  | "listPlaces"
  | "getPlace"
  | "getNextBoats"
  | "getTides";

type Success<T> = Extract<T, { ok: true }>;
type DataOf<K extends keyof ApiClient> = Success<
  Awaited<ReturnType<ApiClient[K]>>
>["data"];
type ParamsOf<K extends keyof ApiClient> = Parameters<ApiClient[K]>[0];
type QueryOf<K extends keyof ApiClient> = Parameters<ApiClient[K]>[1];

/**
 * What a method takes after its path params: `[query?: T]`, or `[]` when it
 * takes no query. The type is what a caller without a default would write, so
 * a parameter with a default compares equal to one without.
 */
type QueryArgs<F extends (...args: never[]) => unknown> =
  Parameters<F> extends [params: unknown, ...rest: infer Rest]
    ? Rest extends [query?: infer Q, ...more: unknown[]]
      ? [query?: NonNullable<Q>]
      : []
    : [];

/**
 * The query argument the registry asks for, per operation: z.input of its
 * query schema when that is a zod object, and no argument at all when the
 * operation declares none. Derived over the operation ids, so nothing here
 * lists them. `-readonly` because OPERATIONS is `as const`: a mapping over
 * its keys would otherwise make every property readonly, as its are.
 */
type QueryArgsFromRegistry = {
  -readonly [
    K in keyof typeof OPERATIONS
  ]: (typeof OPERATIONS)[K]["query"] extends z.ZodObject
    ? [query?: z.input<NonNullable<(typeof OPERATIONS)[K]["query"]>>]
    : [];
};

/** The query argument each client method really takes. */
type QueryArgsFromClient = {
  [K in keyof ApiClient]: QueryArgs<ApiClient[K]>;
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
      "getDestination",
      "getMetaBuild",
      "getNextBoats",
      "getPlace",
      "getTides",
      "listPlaces",
    ] satisfies HandWrittenIds[]);
  });

  it("exposes one callable method per operation", () => {
    for (const id of Object.keys(operations) as OperationId[]) {
      expect(typeof client[id], id).toBe("function");
    }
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
      z.infer<typeof boatResponseSchema>["data"]
    >();
    expectTypeOf<DataOf<"getTides">>().toEqualTypeOf<
      z.infer<typeof tideResponseSchema>["data"]
    >();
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

    expectTypeOf<QueryOf<"listPlaces">>().toEqualTypeOf<
      z.input<typeof placeListQuerySchema> | undefined
    >();
    expectTypeOf<QueryOf<"getPlace">>().toEqualTypeOf<
      z.input<typeof placeQuerySchema> | undefined
    >();
    expectTypeOf<QueryOf<"getNextBoats">>().toEqualTypeOf<
      z.input<typeof boatQuerySchema> | undefined
    >();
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

  it("takes a query exactly when the registry declares a query schema, typed as its input", () => {
    expectTypeOf<keyof QueryArgsFromClient>().toEqualTypeOf<
      keyof QueryArgsFromRegistry
    >();
    // @ts-expect-error red at the round-3 red commit: getDestination and getTides take no query argument while the registry declares z.strictObject({})
    expectTypeOf<QueryArgsFromClient>().toEqualTypeOf<QueryArgsFromRegistry>();
  });
});
