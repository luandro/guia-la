// Contracts of the publish state writes (07-6b): a place is named by the path,
// and the body carries only the version the editor holds.
import { z } from "zod";

/** The version an editor holds; the UPDATE compares it, so a stale one writes nothing. */
export const adminPlaceVersionBodySchema = z.strictObject({});
