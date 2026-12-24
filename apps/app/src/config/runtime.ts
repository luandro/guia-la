import Constants from "expo-constants";

import { validateAppExtra, type AppExtra } from "./env";

/**
 * Runtime view of the app config: whatever app.config.ts computed at config
 * time (from APP_ENV/APP_VARIANT) arrives in the bundle through
 * expo.extra, validated here. No EXPO_PUBLIC_* variables exist (SPEC.md —
 * nothing to expose yet).
 */
export function getAppConfig(): AppExtra {
  return validateAppExtra(Constants.expoConfig?.extra);
}

/**
 * Base URL for the API client of this build, or null when the build has no
 * API (spec mvp-cotijuba 3). A published address is used as is on every
 * platform. Unset means same origin on web, where the client's relative
 * paths reach the page's own host, and no API on native, where API screens
 * show the error state.
 */
export function apiBaseUrlFor(
  apiUrl: string | undefined,
  platform: string,
): string | null {
  if (apiUrl !== undefined) return apiUrl;
  return platform === "web" ? "" : null;
}
