import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./index.mjs";

function ids(source: string) {
  return new Linter()
    .verify(
      source,
      [
        {
          files: ["**/*.tsx"],
          languageOptions: { parser: tseslint.parser },
          plugins: { i18n: plugin },
          rules: { "i18n/no-user-facing-literal": "error" },
        },
      ],
      "c.tsx",
    )
    .map((m) => m.messageId);
}

describe("typed object wrappers", () => {
  it("flags options and accessibilityValue objects under as/satisfies", () => {
    expect(
      ids('const a = <S options={{ title: "Home" } as const} />;'),
    ).toEqual(["optionKey"]);
    expect(
      ids('const a = <S options={{ title: "Home" } satisfies Opts} />;'),
    ).toEqual(["optionKey"]);
    expect(
      ids(
        'const a = <i accessibilityValue={{ text: "half full" } as const} />;',
      ),
    ).toEqual(["jsxAttribute"]);
  });
});
