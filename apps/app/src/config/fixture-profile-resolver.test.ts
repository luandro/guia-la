import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import {
  appVariantSchema,
  destinationForVariant,
} from "@guia-la/core/identity";
import { describe, expect, it } from "vitest";

type Resolution = { moduleName: string; platform: string | null };
type ResolveContext = {
  resolveRequest: (
    context: ResolveContext,
    moduleName: string,
    platform: string | null,
  ) => Resolution;
};
type FixtureProfileResolver = (
  context: ResolveContext,
  moduleName: string,
  platform: string | null,
) => Resolution;

const require = createRequire(import.meta.url);
const { createFixtureProfileResolver } =
  require("../../fixture-profile-resolver.cjs") as {
    createFixtureProfileResolver: (
      variant: unknown,
      contentDir?: string,
    ) => FixtureProfileResolver;
  };

const context: ResolveContext = {
  resolveRequest: (_context, moduleName, platform) => ({
    moduleName,
    platform,
  }),
};

describe("fixture profile Metro resolver", () => {
  it.each(appVariantSchema.options)(
    "%s selects only its core-derived destination profile",
    (variant) => {
      const resolve = createFixtureProfileResolver(variant);
      expect(resolve(context, "@guia-la/fixtures/profile", "web")).toEqual({
        moduleName: `@guia-la/fixtures/profiles/${destinationForVariant(variant)}`,
        platform: "web",
      });
    },
  );

  it("delegates every unrelated specifier unchanged", () => {
    const resolve = createFixtureProfileResolver("cotijuba-web");
    expect(resolve(context, "@guia-la/fixtures", "ios")).toEqual({
      moduleName: "@guia-la/fixtures",
      platform: "ios",
    });
    expect(resolve(context, "react-native", null)).toEqual({
      moduleName: "react-native",
      platform: null,
    });
  });

  it("reads the launch's content in place of every fixture file, and nothing else", () => {
    const fixtures = join(import.meta.dirname, "../../../../packages/fixtures");
    const found = (filePath: string) =>
      createFixtureProfileResolver("cotijuba-web", "/launch/content")(
        {
          resolveRequest: () => ({ type: "sourceFile", filePath }),
        } as unknown as ResolveContext,
        "any",
        "web",
      );
    expect(found(join(fixtures, "cotijuba/places.json"))).toEqual({
      type: "sourceFile",
      filePath: "/launch/content/cotijuba/places.json",
    });
    for (const other of [
      join(fixtures, "src/profiles/cotijuba.ts"),
      join(fixtures, "../core/package.json"),
    ]) {
      expect(found(other)).toHaveProperty("filePath", other);
    }
  });

  it("fails fast for an invalid APP_VARIANT", () => {
    expect(() => createFixtureProfileResolver("every-destination")).toThrow(
      /APP_VARIANT/,
    );
  });

  it("uses the profile specifier at the production app seam", () => {
    const source = readFileSync(
      new URL("../data/destination.ts", import.meta.url),
      "utf8",
    );
    expect(source).toContain('from "@guia-la/fixtures/profile"');
    expect(source).not.toContain('from "@guia-la/fixtures"');
  });
});
