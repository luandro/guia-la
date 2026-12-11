import { z } from "zod";

import { destinationParamsSchema, slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

/** GET /v1/admin/destinations/:slug/whoami: the destination slug, the same validator as the public route. */
export const whoamiParamsSchema = destinationParamsSchema;
/** No query keys: the destination comes from the path, never from a query. */
export const whoamiQuerySchema = z.strictObject({});

/** Who is calling: the verified Access identity, and the role stored for the path's destination. */
export const whoamiDataSchema = z.strictObject({
  /** Lowercased, which is how editor_roles stores it. */
  email: z.string().min(1).max(254).regex(/@/),
  role: z.enum(["editor", "admin"]),
  destination_slug: slugSchema,
});
export type WhoamiData = z.infer<typeof whoamiDataSchema>;

/** GET /v1/admin/destinations/:slug/whoami: the principal in the success envelope. */
export const whoamiResponseSchema = successEnvelopeSchema(whoamiDataSchema);
