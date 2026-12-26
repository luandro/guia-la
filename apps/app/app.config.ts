import { z } from "zod";

import type { ExpoConfig } from "expo/config";

import {
  appVariantSchema,
  destinationForVariant,
  type DestinationKey,
} from "@guia-la/core/identity";

// Composed widget config (Phase 06 unit 06-4b): plain JavaScript written by
// `pnpm compose` beside this file (git-ignored, regenerated before any
// consumer runs). Only permissions and config plugins derived from the
// selected profile's widgets live there; nothing generated is inlined here.
import generatedConfig from "./app.config.generated.js";

/**
 * guia.la pilot app config (task 02-7).
 *
 * - `web.output: "static"` is explicit. Never rely on the default: the SDK 58
 *   changelog and the publish guide contradict each other about what an
 *   unset value means (expo-stack research §1.3 / S2).
 * - asyncRoutes stays at the SDK 58 default (enabled on web): one JS chunk
 *   per route keeps per-page payloads small across the ×6 locale tree
 *   (decision recorded in docs/features/phase-02-skeleton/plan.md).
 * - Config-time env guard: APP_ENV and APP_VARIANT must be set; a missing or
 *   invalid variable throws here, naming it, before any build work starts.
 *   APP_VARIANT selects the destination fixture set via expo.extra.
 * - APP_API_URL is optional (spec mvp-cotijuba 3): an http(s) URL without
 *   credentials, published as extra.apiUrl. Anything else throws here, naming
 *   it. src/config/env.ts holds the runtime twin of the rule; this file
 *   cannot import it under Expo's config loader.
 *
 * Destination identity comes from @guia-la/core/identity, whose package
 * subpath has no relative TypeScript imports for the Expo config loader to
 * traverse. The full env module is not imported here; the real `expo config`
 * test guards this Node-specific boundary.
 */

const appEnvSchema = z.enum([
  "development",
  "preview",
  "staging",
  "production",
]);
declare const process: {
  env: Record<string, string | undefined>;
};

function requireVar<T extends string>(
  name: string,
  options: readonly T[],
  example: T,
  env: Record<string, string | undefined>,
): T {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new Error(
      `Missing required environment variable ${name}. Build scripts set it explicitly; e.g. ${name}=${example}`,
    );
  }
  if (!(options as readonly string[]).includes(value)) {
    throw new Error(
      `Environment variable ${name} is invalid: got ${JSON.stringify(value)}, expected one of: ${options.join(", ")}`,
    );
  }
  return value as T;
}

/**
 * An http(s) URL without credentials (spec mvp-cotijuba 3): the optional
 * APP_API_URL. The text must carry its own `//` authority: the URL parser
 * also accepts `https:host`, which a fetch would then resolve against the
 * page showing. Whitespace is rejected rather than trimmed, so what is
 * published is exactly what was validated.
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
  env: Record<string, string | undefined>,
): z.infer<V> | undefined {
  const value = env[name];
  if (value === undefined || value === "") return undefined;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `Environment variable ${name} is invalid: expected ${expected}; e.g. ${name}=${example}`,
    );
  }
  return parsed.data;
}

const appEnv = requireVar(
  "APP_ENV",
  appEnvSchema.options,
  "development",
  process.env,
);
const appVariant = requireVar(
  "APP_VARIANT",
  appVariantSchema.options,
  "cotijuba-web",
  process.env,
);
const apiUrl = optionalVar(
  "APP_API_URL",
  "an http(s) URL without credentials",
  "https://api.example.com",
  apiUrlSchema,
  process.env,
);
const destinationId = destinationForVariant(appVariant);

// Splash background per destination, mirroring each preset's light and
// dark `background` tokens in packages/ui/src/theme/presets.ts. Literals
// stay local to keep Expo config evaluation narrow; app-config.test.ts keeps
// them synchronized with the presets. The dark entry exists because
// userInterfaceStyle is "automatic" and the root layout follows the OS
// scheme: without it a dark-mode user gets a light splash flashing before
// the dark first screen (PR #19 review round 3).
const SPLASH_BACKGROUND = {
  cotijuba: { light: "#F7F3E8", dark: "#0C1F1B" },
  serra: { light: "#F4F2ED", dark: "#14181F" },
} as const satisfies Record<DestinationKey, { light: string; dark: string }>;

const splashBackground = SPLASH_BACKGROUND[destinationId];

// D-01 candidate id (la.guia.app) — permanent after the first store release,
// so only production uses it, and only after the owner confirms the domain.
// Every other environment gets a suffixed id that can never collide.
const APP_ID_BASE = "la.guia.app";
const appId =
  appEnv === "production" ? APP_ID_BASE : `${APP_ID_BASE}.${appEnv}`;

const config: ExpoConfig = {
  name: "guia.la",
  // owner, slug and extra.eas.projectId must name the same EAS project.
  owner: "luandro",
  slug: "guiala",
  version: "0.1.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "guiala",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: appId,
    icon: "./assets/expo.icon",
  },
  android: {
    package: appId,
    adaptiveIcon: {
      backgroundColor: "#E6F4FE",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    permissions: generatedConfig.permissions,
  },
  web: {
    output: "static",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        // Mirrors each preset's light and dark `background` tokens in
        // packages/ui/src/theme/presets.ts; app-config.test.ts guards the
        // deliberately local literals.
        backgroundColor: splashBackground.light,
        dark: { backgroundColor: splashBackground.dark },
        image: "./assets/images/splash-icon.png",
        imageWidth: 76,
      },
    ],
    // No expo-localization config plugin (PR #14 review): nothing imports
    // the module, and reading device locales needs no plugin. Re-add it
    // only when code depends on the native localization metadata it pins.
    ...generatedConfig.plugins,
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    appEnv,
    appVariant,
    destinationId,
    apiUrl,
    // Public identifier of @luandro/guiala, not a secret.
    eas: { projectId: "be2cdd2d-9351-4e30-bc81-001c43e425f0" },
  },
};

export default config;
