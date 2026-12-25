import { describe, expect, it, vi } from "vitest";

import { destinationForVariant, parseAppEnv, validateAppExtra } from "./env.js";
import { apiBaseUrlFor } from "./runtime.js";

// runtime.ts reads expo-constants as it loads; the address rule under test
// below is pure, so the module is stubbed rather than initialised.
vi.mock("expo-constants", () => ({ default: { expoConfig: undefined } }));

describe("parseAppEnv", () => {
  it("accepts valid APP_ENV and APP_VARIANT", () => {
    expect(
      parseAppEnv({ APP_ENV: "development", APP_VARIANT: "cotijuba-web" }),
    ).toEqual({ appEnv: "development", appVariant: "cotijuba-web" });
  });

  it("names APP_ENV when it is missing", () => {
    expect(() => parseAppEnv({ APP_VARIANT: "flagship" })).toThrow(/APP_ENV/);
  });

  it("names APP_VARIANT when it is missing", () => {
    expect(() => parseAppEnv({ APP_ENV: "production" })).toThrow(/APP_VARIANT/);
  });

  it("names the variable when a value is outside the enum", () => {
    expect(() =>
      parseAppEnv({ APP_ENV: "prod", APP_VARIANT: "flagship" }),
    ).toThrow(/APP_ENV/);
    expect(() =>
      parseAppEnv({ APP_ENV: "development", APP_VARIANT: "cotijuba" }),
    ).toThrow(/APP_VARIANT/);
  });
});

describe("destinationForVariant", () => {
  it("maps cotijuba-web -> cotijuba", () => {
    expect(destinationForVariant("cotijuba-web")).toBe("cotijuba");
  });

  it("maps serra-web -> serra", () => {
    expect(destinationForVariant("serra-web")).toBe("serra");
  });

  it("maps flagship -> cotijuba (pilot destination)", () => {
    expect(destinationForVariant("flagship")).toBe("cotijuba");
  });
});

describe("validateAppExtra (runtime config from expo.extra)", () => {
  it("accepts the shape app.config.ts publishes", () => {
    expect(
      validateAppExtra({
        appEnv: "development",
        appVariant: "cotijuba-web",
        destinationId: "cotijuba",
      }),
    ).toEqual({
      appEnv: "development",
      appVariant: "cotijuba-web",
      destinationId: "cotijuba",
    });
  });

  it("names extra when the app config did not run (missing destinationId)", () => {
    expect(() => validateAppExtra(undefined)).toThrow(/app config/i);
    expect(() =>
      validateAppExtra({ appEnv: "development", appVariant: "flagship" }),
    ).toThrow(/destinationId/);
  });
});

/**
 * The API address (spec mvp-cotijuba 3). env.ts holds two gates over the
 * same rule: parseAppEnv at config time (names the variable) and
 * validateAppExtra over what the build published (names the field).
 * app-config.test.ts runs the first through the real app.config.ts.
 */
const apiEnv = { APP_ENV: "development", APP_VARIANT: "cotijuba-web" };
const apiExtra = {
  appEnv: "development",
  appVariant: "cotijuba-web",
  destinationId: "cotijuba",
};
/** Addresses no build may publish: another scheme, no authority of their own, or credentials. */
const rejectedApiUrls = [
  "ftp://api.guia.la",
  "api.guia.la",
  "//api.guia.la",
  // A fetch accepts these two and resolves them against the page that is
  // showing, so they are rejected as written.
  "https:api.guia.la",
  "/v1",
  "javascript:alert(1)",
  "http://",
  "https://user@api.guia.la",
  "https://user:pw@api.guia.la",
  " https://api.guia.la",
  "https://api.guia.la/v1 ",
  "https://api.example.com?k=1",
  "https://api.example.com#x",
  "https://api.example.com?",
  "https://api.example.com#",
];
const acceptedApiUrls = [
  "https://api.guia.la",
  "http://localhost:8787",
  "https://api.example.com/prefix",
];

describe("APP_API_URL at config time (parseAppEnv)", () => {
  it.each(acceptedApiUrls)("returns %s as apiUrl", (apiUrl) => {
    expect(parseAppEnv({ ...apiEnv, APP_API_URL: apiUrl })).toEqual({
      appEnv: "development",
      appVariant: "cotijuba-web",
      apiUrl,
    });
  });

  it("leaves apiUrl unset while APP_API_URL is unset or empty", () => {
    expect(parseAppEnv(apiEnv).apiUrl).toBeUndefined();
    expect(parseAppEnv({ ...apiEnv, APP_API_URL: "" }).apiUrl).toBeUndefined();
  });

  it.each(rejectedApiUrls)("rejects %j naming APP_API_URL", (apiUrl) => {
    expect(() => parseAppEnv({ ...apiEnv, APP_API_URL: apiUrl })).toThrow(
      /APP_API_URL/,
    );
  });

  it("never echoes a rejected address: it may hold credentials", () => {
    let message = "no failure";
    try {
      parseAppEnv({
        ...apiEnv,
        APP_API_URL: ["https://owner:", "s3cret@api.guia.la"].join(""),
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/APP_API_URL/);
    expect(message).not.toMatch(/owner|s3cret/);
  });
});

describe("apiUrl in the published extra (validateAppExtra)", () => {
  it.each(acceptedApiUrls)(
    "keeps the address app.config.ts published (%s)",
    (apiUrl) => {
      expect(validateAppExtra({ ...apiExtra, apiUrl })).toEqual({
        ...apiExtra,
        apiUrl,
      });
    },
  );

  it.each(rejectedApiUrls)("rejects %j naming the apiUrl field", (apiUrl) => {
    expect(() => validateAppExtra({ ...apiExtra, apiUrl })).toThrow(/apiUrl/);
  });
});

describe("apiBaseUrlFor", () => {
  it("is the published address on every platform", () => {
    for (const platform of ["web", "ios", "android"]) {
      expect(apiBaseUrlFor("https://api.guia.la", platform)).toBe(
        "https://api.guia.la",
      );
    }
  });

  it("is same origin when unset on web: the client sends relative paths", () => {
    expect(apiBaseUrlFor(undefined, "web")).toBe("");
  });

  it("is no API at all when unset on native", () => {
    expect(apiBaseUrlFor(undefined, "ios")).toBeNull();
    expect(apiBaseUrlFor(undefined, "android")).toBeNull();
  });
});
