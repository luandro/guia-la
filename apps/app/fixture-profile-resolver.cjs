const {
  appVariantSchema,
  destinationForVariant,
} = require("@guia-la/core/identity");

const FIXTURE_PROFILE_SPECIFIER = "@guia-la/fixtures/profile";

/**
 * Interim fixture-only selector for issue #113. Phase 06 may replace this
 * with its generated explicit-static-import profile registry; no widgets,
 * routes, permissions, or runtime flags are composed here.
 */
function createFixtureProfileResolver(appVariant) {
  const parsed = appVariantSchema.safeParse(appVariant);
  if (!parsed.success) {
    throw new Error(
      `APP_VARIANT is invalid for fixture profile selection: ${JSON.stringify(appVariant)}; expected ${appVariantSchema.options.join(", ")}`,
    );
  }
  const destinationId = destinationForVariant(parsed.data);
  const profileSpecifier = `@guia-la/fixtures/profiles/${destinationId}`;

  return (context, moduleName, platform) =>
    context.resolveRequest(
      context,
      moduleName === FIXTURE_PROFILE_SPECIFIER ? profileSpecifier : moduleName,
      platform,
    );
}

module.exports = {
  FIXTURE_PROFILE_SPECIFIER,
  createFixtureProfileResolver,
};
