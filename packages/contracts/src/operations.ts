// RED stub (07-4d): the real operation table lands with the green commit.
// The shape is fixed here so the failing tests and the client compile.
import type { z } from "zod";

import { placeParamsSchema } from "./place";

/** Params/query are zod objects whose shape names the path/query parameters. */
export type Operation = {
  readonly method: "GET";
  readonly path: string;
  readonly params: z.ZodObject | undefined;
  readonly query: z.ZodObject | undefined;
  readonly response: z.ZodType;
  readonly errors: readonly number[];
};

/** GET /v1/destinations/:slug/places: the destination slug only. */
export const listPlacesParamsSchema = placeParamsSchema.pick({ slug: true });

export const OPERATIONS: Record<string, Operation> = {};
