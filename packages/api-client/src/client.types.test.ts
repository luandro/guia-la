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

  it("accepts a query exactly when the operation declares query keys", () => {
    client.listPlaces({ slug: "cotijuba" }, { limit: "5" });
    client.getPlace({ slug: "cotijuba", placeSlug: "praia" }, { locale: "en" });
    client.getNextBoats({ slug: "cotijuba" }, { limit: "5" });

    // @ts-expect-error getTides has no query keys
    client.getTides({ slug: "cotijuba" }, {});
    // @ts-expect-error getDestination has no query keys
    client.getDestination({ slug: "cotijuba" }, {});
    // @ts-expect-error getMetaBuild has no query keys
    client.getMetaBuild({});
  });
});
