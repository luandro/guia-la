// Contracts of the media registration route (07-6b): metadata only, no upload
// or presign (07-7). A media row is a draft until 07-7 publishes it.
import { z } from "zod";

export const adminMediaCreateBodySchema = z.strictObject({});
export const adminMediaDataSchema = z.never();
export const adminMediaResponseSchema = z.never();
