import { z } from "zod";

// RED stub: replaced in the green commit.
export const ERROR_CODES = [] as const;
export const CACHE_CLASSES = [] as const;
export type ErrorCode = string;
export type CacheClass = string;
export const metaSchema = z.any();
export const buildInfoSchema = z.any();
export const errorEnvelopeSchema = z.any();
export const successEnvelopeSchema = (data: z.ZodType) => {
  void data;
  return z.any();
};
