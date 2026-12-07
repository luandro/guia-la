import { z } from "zod";

/** Stable error contract: clients localize by `code`; `message` is developer English. */
export const ERROR_CODES = [
  "bad_request",
  "unauthorized",
  "forbidden",
  "not_found",
  "method_not_allowed",
  "conflict",
  "unprocessable",
  "unsupported_locale",
  "rate_limited",
  "internal_error",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const CACHE_CLASSES = [
  "public-short",
  "public-static",
  "no-store",
  "private-no-store",
] as const;
export type CacheClass = (typeof CACHE_CLASSES)[number];

export const metaSchema = z.strictObject({
  destination: z.string().min(1).nullable(),
  locale: z.string().min(1),
  fallback: z.boolean(),
  generated_at: z.iso.datetime(),
  source: z.string().min(1),
  valid_until: z.iso.datetime().nullable(),
  cache: z.enum(CACHE_CLASSES),
});

export const successEnvelopeSchema = <T extends z.ZodType>(data: T) =>
  z.strictObject({ data, meta: metaSchema });

export const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum(ERROR_CODES),
    reason: z.string().min(1),
    message: z.string().min(1),
    requestId: z.string().min(1),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

/** GET /v1/meta/build; every field is the literal "unknown" when not injected. */
export const buildInfoSchema = z.strictObject({
  commit: z.string().min(1),
  builtAt: z.string().min(1),
  migrationHash: z.string().min(1),
});
export type BuildInfo = z.infer<typeof buildInfoSchema>;

/** GET /v1/meta/build: the build info in the success envelope. */
export const buildResponseSchema = successEnvelopeSchema(buildInfoSchema);
