import { execFileSync, spawnSync } from "child_process";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  appEnvSchema,
  appVariantSchema,
  destinationForVariant,
} from "./env.js";
// Deep import, not the @guia-la/ui barrel: this file is exercised by the
// pure-logic app tests (node environment), and the barrel transitively
// imports react-native, whose Flow sources vite cannot parse there (same
// constraint as place-row-accessibility.ts). The presets module itself is
// pure data, so the splash test can compare against the real tokens.
import { DESTINATION_IDS } from "@guia-la/core/identity";
import { themePresets } from "@guia-la/ui/src/theme/presets";

/**
 * app.config.ts and src/config/env.ts share core destination identity while
 * keeping their separate app-env contracts equivalent. These tests import
 * app.config.ts directly and also exercise the real Expo config loader.
 */

async function loadConfig() {
  vi.resetModules();
  const mod = await import("../../app.config");
  return mod.default;
}

describe("app.config.ts", () => {
  it("publishes validated extra for every variant and pins static web output", async () => {
    for (const appEnv of appEnvSchema.options) {
      for (const appVariant of appVariantSchema.options) {
        process.env.APP_ENV = appEnv;
        process.env.APP_VARIANT = appVariant;
        const config = await loadConfig();
        expect(config.extra).toEqual({
          appEnv,
          appVariant,
          destinationId: destinationForVariant(appVariant),
          eas: { projectId: "be2cdd2d-9351-4e30-bc81-001c43e425f0" },
        });
        expect(config.web?.output).toBe("static");
        expect(config.name).toBe("guia.la");
        // owner, slug and projectId name one EAS project, @luandro/guiala.
        // EAS refuses to build when they disagree.
        expect(config.owner).toBe("luandro");
        expect(config.slug).toBe("guiala");
        // D-01: la.guia.app is permanent after the first store release, so
        // only production may ship it (PR #14 review round C); every other
        // env gets a suffixed id that can never collide with the store id.
        const expectedAppId =
          appEnv === "production" ? "la.guia.app" : `la.guia.app.${appEnv}`;
        expect(config.ios?.bundleIdentifier).toBe(expectedAppId);
        expect(config.android?.package).toBe(expectedAppId);
      }
    }
    delete process.env.APP_ENV;
    delete process.env.APP_VARIANT;
  });

  it("mirrors each preset's light and dark background tokens in the splash plugin", async () => {
    // The splash must follow the OS scheme in both directions (PR #19
    // review round 3): light values mirror each preset's light `background`
    // token, dark values its dark `background` token. The expected values
    // come from the presets themselves (round 7): a hand-typed copy here
    // would stay green when an owner retunes a preset, which is exactly
    // the drift this test exists to catch.
    const splashByDestination = Object.fromEntries(
      DESTINATION_IDS.map((id) => [
        id,
        {
          light: themePresets[id].colors.light.background,
          dark: themePresets[id].colors.dark.background,
        },
      ]),
    );
    for (const appVariant of appVariantSchema.options) {
      process.env.APP_ENV = "development";
      process.env.APP_VARIANT = appVariant;
      const config = await loadConfig();
      const destination = destinationForVariant(appVariant);
      const splash = (config.plugins ?? []).find(
        (plugin) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen",
      ) as
        | [
            string,
            { backgroundColor?: string; dark?: { backgroundColor?: string } },
          ]
        | undefined;
      const expected = splashByDestination[destination];
      expect(splash?.[1]?.backgroundColor).toBe(expected.light);
      expect(splash?.[1]?.dark?.backgroundColor).toBe(expected.dark);
    }
    delete process.env.APP_ENV;
    delete process.env.APP_VARIANT;
  });

  it("does not register the expo-localization config plugin", async () => {
    process.env.APP_ENV = "development";
    process.env.APP_VARIANT = "cotijuba-web";
    const config = await loadConfig();
    // Nothing imports expo-localization, and reading device locales at
    // runtime works without the config plugin (it only pins native
    // localization metadata). Re-add it only when code needs that metadata.
    expect(config.plugins ?? []).not.toContain("expo-localization");
    delete process.env.APP_ENV;
    delete process.env.APP_VARIANT;
  });

  it("throws naming APP_VARIANT when it is unset", async () => {
    process.env.APP_ENV = "development";
    delete process.env.APP_VARIANT;
    await expect(loadConfig()).rejects.toThrow(/APP_VARIANT/);
  });

  it("throws naming APP_ENV when it is unset", async () => {
    delete process.env.APP_ENV;
    process.env.APP_VARIANT = "flagship";
    await expect(loadConfig()).rejects.toThrow(/APP_ENV/);
  });

  it("rejects an invalid APP_ENV value naming the variable", async () => {
    process.env.APP_ENV = "prod";
    process.env.APP_VARIANT = "flagship";
    await expect(loadConfig()).rejects.toThrow(/APP_ENV/);
  });

  // The Expo config loader runs app.config.ts in Node and transpiles only
  // that one file — nested extensionless .ts imports do not resolve there.
  // This test runs the real command so a config that only works under
  // Vite cannot pass the suite.
  it(
    "loads through the real Expo config loader (node)",
    { timeout: 90_000 },
    () => {
      const appDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
      const output = execFileSync(
        join(appDir, "node_modules", ".bin", "expo"),
        ["config", "--type", "public", "--json"],
        {
          cwd: appDir,
          encoding: "utf8",
          env: {
            ...process.env,
            APP_ENV: "development",
            APP_VARIANT: "cotijuba-web",
            // Keep the loader from picking up interactive/environment cruft.
            CI: "1",
          },
        },
      );
      const config = JSON.parse(output) as {
        web?: { output?: string };
        extra?: { destinationId?: string };
      };
      expect(config.web?.output).toBe("static");
      expect(config.extra?.destinationId).toBe("cotijuba");
    },
  );
});

/**
 * The API address (spec mvp-cotijuba 3): APP_API_URL is optional, is
 * published as extra.apiUrl, and anything but an http(s) URL without
 * credentials fails the build naming the variable. env.test.ts runs the same
 * address list through the runtime twin of the rule.
 */
describe("APP_API_URL", () => {
  const appDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  /** Addresses no build may publish: another scheme, no authority of their own, or credentials. */
  const rejected = [
    "ftp://api.guia.la",
    "api.guia.la",
    "//api.guia.la",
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
  const accepted = [
    "https://api.guia.la",
    "http://localhost:8787",
    "https://api.example.com/prefix",
  ];

  function setEnv(apiUrl: string | undefined) {
    process.env.APP_ENV = "development";
    process.env.APP_VARIANT = "cotijuba-web";
    if (apiUrl === undefined) delete process.env.APP_API_URL;
    else process.env.APP_API_URL = apiUrl;
  }

  afterEach(() => {
    delete process.env.APP_ENV;
    delete process.env.APP_VARIANT;
    delete process.env.APP_API_URL;
  });

  it.each(accepted)("publishes %s as extra.apiUrl", async (apiUrl) => {
    setEnv(apiUrl);
    const config = await loadConfig();
    expect(config.extra).toEqual({
      appEnv: "development",
      appVariant: "cotijuba-web",
      destinationId: "cotijuba",
      apiUrl,
      eas: { projectId: "be2cdd2d-9351-4e30-bc81-001c43e425f0" },
    });
  });

  it("publishes no apiUrl while APP_API_URL is unset or empty", async () => {
    const published = async () =>
      (await loadConfig()).extra as { apiUrl?: string } | undefined;
    setEnv(undefined);
    expect((await published())?.apiUrl).toBeUndefined();
    setEnv("");
    expect((await published())?.apiUrl).toBeUndefined();
  });

  it.each(rejected)(
    "fails the build naming APP_API_URL for %j",
    async (apiUrl) => {
      setEnv(apiUrl);
      await expect(loadConfig()).rejects.toThrow(/APP_API_URL/);
    },
  );

  it("fails without echoing a rejected address: it may hold credentials", async () => {
    setEnv(["https://owner:", "s3cret@api.guia.la"].join(""));
    const failure = await loadConfig().then(
      () => "no failure",
      (error: unknown) => (error as Error).message,
    );
    expect(failure).toMatch(/APP_API_URL/);
    expect(failure).not.toMatch(/owner|s3cret/);
  });

  // The same two outcomes through Expo's own loader, which is what a build
  // and `expo config` run (see the loader test above). One load per test, so
  // each has the whole timeout for its own process.
  const readThroughExpo = (apiUrl: string) =>
    spawnSync(
      join(appDir, "node_modules", ".bin", "expo"),
      ["config", "--type", "public", "--json"],
      {
        cwd: appDir,
        encoding: "utf8",
        env: {
          ...process.env,
          APP_ENV: "development",
          APP_VARIANT: "cotijuba-web",
          APP_API_URL: apiUrl,
          CI: "1",
        },
      },
    );

  it(
    "publishes a valid APP_API_URL through the real Expo config loader",
    { timeout: 90_000 },
    () => {
      const valid = readThroughExpo("https://api.guia.la");
      expect(valid.status, valid.stderr).toBe(0);
      expect(
        (JSON.parse(valid.stdout) as { extra?: { apiUrl?: string } }).extra
          ?.apiUrl,
      ).toBe("https://api.guia.la");
    },
  );

  it(
    "fails the real Expo config load naming APP_API_URL, without echoing the address",
    { timeout: 90_000 },
    () => {
      const invalid = readThroughExpo(
        ["https://owner:", "s3cret@api.guia.la"].join(""),
      );
      const output = invalid.stdout + invalid.stderr;
      expect(invalid.status).not.toBe(0);
      expect(output).toContain("APP_API_URL");
      expect(output).not.toMatch(/owner|s3cret/);
    },
  );
});
