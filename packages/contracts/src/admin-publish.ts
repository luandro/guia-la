// Contracts of the publish state writes (07-6b): a place is named by the path,
// and the body carries only the version the editor holds.
import { z } from "zod";

/**
 * The version an editor holds; the UPDATE compares it, so a stale one writes
 * nothing and answers 409. No status: the route decides which transition it is.
 */
export const adminPlaceVersionBodySchema = z.strictObject({
  version: z.int().positive(),
});
