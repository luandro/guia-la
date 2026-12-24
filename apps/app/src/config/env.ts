import { z } from "zod";

import {
  appVariantSchema,
  destinationForVariant,
  destinationIdSchema,
} from "@guia-la/core/identity";
import type { AppVariant, DestinationKey } from "@guia-la/core/identity";

export { appVariantSchema, destinationForVariant };
export type { AppVariant, DestinationKey };

/**
 * App environment contract (task 02-7): both variables are required at
 * config time; a missing or invalid one fails the build immediately with a
 * message naming the variable. Destination and variant identity come from
 * @guia-la/core/identity, also used by app.config.ts and Metro.
 */

export const appEnvSchema = z.enum([
  "development",
  "preview",
  "staging",
  "production",
]);

export type AppEnv = z.infer<typeof appEnvSchema>;

/**
 * Validate process.env at config time. Throws naming the missing/invalid
 * variable — this is the fail-fast guard task 02-7 requires.
 */
export function parseAppEnv(processEnv: Record<string, string | undefined>): {
  appEnv: AppEnv;
  appVariant: AppVariant;
  /** Absent while APP_API_URL is unset or empty. */
  apiUrl: string | undefined;
} {
  const appEnv = requireVar("APP_ENV", appEnvSchema, "development", processEnv);
  const appVariant = requireVar(
    "APP_VARIANT",
    appVariantSchema,
    "cotijuba-web",
    processEnv,
  );
  const apiUrl = optionalVar(
    "APP_API_URL",
    "an http(s) URL without credentials",
    "https://api.example.com",
    apiUrlSchema,
    processEnv,
  );
  return { appEnv, appVariant, apiUrl };
}

function requireVar<V extends z.ZodType, T extends z.infer<V>>(
  name: string,
  schema: V,
  example: string,
  processEnv: Record<string, string | undefined>,
): T {
  const value = processEnv[name];
  if (value === undefined || value === "") {
    throw new Error(
      `Missing required environment variable ${name}. Build scripts set it explicitly; e.g. ${name}=${example}`,
    );
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const options =
      schema instanceof z.ZodEnum
        ? [...schema.options].join(", ")
        : "a valid value";
    throw new Error(
      `Environment variable ${name} is invalid: got ${JSON.stringify(value)}, expected one of: ${options}`,
    );
  }
  return parsed.data as T;
}

/**
 * An http(s) URL without credentials (spec mvp-cotijuba 3): the optional
 * APP_API_URL. app.config.ts holds the config-time copy of this rule, since
 * Expo's config loader cannot import this module from there.
 *
 * The text must carry its own `//` authority: the URL parser also accepts
 * `https:host`, which a fetch would then resolve against the page showing.
 * Whitespace is rejected rather than trimmed, so what is published is exactly
 * what was validated.
 */
function isApiUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value) || /[\s?#]/.test(value)) return false;
  try {
    const { username, password } = new URL(value);
    return username === "" && password === "";
  } catch {
    return false;
  }
}

const apiUrlSchema = z.string().refine(isApiUrl);

/**
 * An optional variable: unset or empty is undefined; a value the schema
 * rejects fails naming the variable. The value is never echoed, since a
 * rejected address may carry credentials.
 */
function optionalVar<V extends z.ZodType>(
  name: string,
  expected: string,
  example: string,
  schema: V,
  processEnv: Record<string, string | undefined>,
): z.infer<V> | undefined {
  const value = processEnv[name];
  if (value === undefined || value === "") return undefined;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `Environment variable ${name} is invalid: expected ${expected}; e.g. ${name}=${example}`,
    );
  }
  return parsed.data;
}

/** The shape app.config.ts publishes through expo.extra. */
export const appExtraSchema = z.object({
  appEnv: appEnvSchema,
  appVariant: appVariantSchema,
  destinationId: destinationIdSchema,
  /** Absent while the build set no APP_API_URL. */
  apiUrl: apiUrlSchema.optional(),
});

export type AppExtra = z.infer<typeof appExtraSchema>;

/** Runtime validation of Constants.expoConfig.extra; names what is missing. */
export function validateAppExtra(extra: unknown): AppExtra {
  if (extra === undefined || extra === null) {
    throw new Error(
      "app config extra is missing: this build ran without APP_ENV/APP_VARIANT (see src/config/env.ts)",
    );
  }
  const parsed = appExtraSchema.safeParse(extra);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .map((issue) => issue.path.join("."))
      .join(", ");
    throw new Error(`invalid app config extra (fields: ${fields})`);
  }
  return parsed.data;
}
