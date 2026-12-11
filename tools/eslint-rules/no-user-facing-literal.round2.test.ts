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

describe("options objects are only navigator contexts", () => {
  it("ignores data objects that happen to nest options.title", () => {
    expect(ids('const chart = { options: { title: "Sales" } };')).toEqual([]);
  });

  it("flags block-body callbacks and bare setOptions", () => {
    expect(
      ids('const a = <S options={() => { return { title: "Home" }; }} />;'),
    ).toEqual(["optionKey"]);
    expect(
      ids(
        'const a = <S options={function () { return { title: "Home" }; }} />;',
      ),
    ).toEqual(["optionKey"]);
    expect(ids('setOptions({ headerTitle: "Home" });')).toEqual(["optionKey"]);
  });
});

describe("wrapped literals", () => {
  it("flags String(...) and array children", () => {
    expect(ids('const a = <p>{String("Hello")}</p>;')).toEqual(["jsxText"]);
    expect(ids('const a = <p>{["Hello"]}</p>;')).toEqual(["jsxText"]);
    expect(ids("const a = <p>{String(n)}</p>;")).toEqual([]);
  });

  it("does not flag the left side of && (kills the guard mutation)", () => {
    expect(ids('const a = <p>{"Hello" && t("x")}</p>;')).toEqual([]);
    expect(ids('const a = <p>{c && "Hello"}</p>;')).toEqual(["jsxText"]);
  });
});
