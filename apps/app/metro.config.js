// Metro config with on-device Storybook (spike S9, PR 03-1).
//
// withStorybook generates .rnstorybook/storybook.requires.ts from the
// stories glob at bundle time. With STORYBOOK_ENABLED unset it replaces
// every Storybook module with an inert stub, so production bundles carry
// no Storybook code (README: "removes all Storybook code from the bundle
// by replacing imports with empty modules").
//
// The /storybook route file is also blocklisted when Storybook is off, so
// Expo Router never discovers it: no dev-only page (with an untranslated
// stub string) reaches the static web export. scripts/s1-assert.sh fails if
// it does.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const {
  withStorybook,
} = require("@storybook/react-native/metro/withStorybook");
const {
  createFixtureProfileResolver,
} = require("./fixture-profile-resolver.cjs");

const enabled = process.env.STORYBOOK_ENABLED === "true";
const defaultConfig = getDefaultConfig(__dirname);

// Issue #113: only the selected profile's static JSON imports enter a
// dedicated build. Phase 06 owns full profile composition and may replace
// this fixture-only selector with generated static imports.
defaultConfig.resolver.resolveRequest = createFixtureProfileResolver(
  process.env.APP_VARIANT,
);

if (!enabled) {
  const routeFile = path.join(__dirname, "src", "app", "storybook.tsx");
  const escaped = routeFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const existing = defaultConfig.resolver.blockList;
  const lists = Array.isArray(existing) ? existing : existing ? [existing] : [];
  defaultConfig.resolver.blockList = [...lists, new RegExp(`^${escaped}$`)];
}

const config = withStorybook(defaultConfig, { enabled });

// Widget packages enter the app bundle graph through the generated
// registry (Phase 06 unit 06-4b), and @guia-la/widget-sdk writes its
// relative specifiers as `./definition.js` — the spelling the Node loader
// hook (tools/d1-parity/ts-resolve.mjs) maps back to the `.ts` source for
// `pnpm compose`. Metro resolves `./definition` extensionless but not an
// explicit `.js`, so retry a failed `.js` specifier as `.ts`. Any existing
// resolveRequest (the Storybook wrapper's) stays in the chain.
const existingResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve =
    existingResolveRequest ??
    ((ctx, name, plat) => ctx.resolveRequest(ctx, name, plat));
  try {
    return resolve(context, moduleName, platform);
  } catch (error) {
    if (moduleName.endsWith(".js")) {
      try {
        return resolve(context, `${moduleName.slice(0, -3)}.ts`, platform);
      } catch {
        // fall through to the original resolution error
      }
    }
    throw error;
  }
};

module.exports = config;
