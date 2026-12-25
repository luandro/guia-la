/* global __dirname */
const path = require("node:path");

const {
  appVariantSchema,
  destinationForVariant,
} = require("@guia-la/core/identity");

const FIXTURE_PROFILE_SPECIFIER = "@guia-la/fixtures/profile";
const FIXTURES_DIR = path.join(__dirname, "../../packages/fixtures");

/**
 * Interim fixture-only selector for issue #113. Phase 06 may replace this
 * with its generated explicit-static-import profile registry; no widgets,
 * routes, permissions, or runtime flags are composed here.
 *
 * APP_CONTENT_DIR (set by tools/launch) holds a file for every fixture file
 * the profile imports; the bundle then reads those, so a launched site
 * carries checked content and none of the fixtures. A file missing there
 * fails the build.
 */
function createFixtureProfileResolver(
  appVariant,
  contentDir = process.env.APP_CONTENT_DIR,
) {
  const parsed = appVariantSchema.safeParse(appVariant);
  if (!parsed.success) {
    throw new Error(
      `APP_VARIANT is invalid for fixture profile selection: ${JSON.stringify(appVariant)}; expected ${appVariantSchema.options.join(", ")}`,
    );
  }
  const destinationId = destinationForVariant(parsed.data);
  const profileSpecifier = `@guia-la/fixtures/profiles/${destinationId}`;

  return (context, moduleName, platform) => {
    const resolution = context.resolveRequest(
      context,
      moduleName === FIXTURE_PROFILE_SPECIFIER ? profileSpecifier : moduleName,
      platform,
    );
    if (!contentDir || !resolution.filePath?.endsWith(".json")) {
      return resolution;
    }
    const fixture = path.relative(FIXTURES_DIR, resolution.filePath);
    return fixture.startsWith("..")
      ? resolution
      : { ...resolution, filePath: path.join(contentDir, fixture) };
  };
}

module.exports = {
  FIXTURE_PROFILE_SPECIFIER,
  createFixtureProfileResolver,
};
