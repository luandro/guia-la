import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./index.mjs";
import {
  NAVIGATOR_OPTION_KEYS,
  USER_FACING_ATTRIBUTES,
} from "./no-user-facing-literal.mjs";

/** Review follow-ups for PR 05-7a: wider expression forms, full attribute
 * coverage, option keys, the JSX-child escape and the real config wiring. */

function lint(source: string, filename = "component.tsx") {
  return new Linter().verify(
    source,
    [
      {
        files: ["**/*.tsx"],
        languageOptions: { parser: tseslint.parser },
        plugins: { i18n: plugin },
        rules: { "i18n/no-user-facing-literal": "error" },
      },
    ],
    filename,
  );
}
const ids = (src: string) => lint(src).map((m) => m.messageId);

describe("expression forms", () => {
  it("flags ternary, logical, concatenation and assertion literals", () => {
    expect(ids('const a = <p>{c ? "Yes" : "No"}</p>;')).toEqual([
      "jsxText",
      "jsxText",
    ]);
    expect(ids('const a = <p>{name || "Unnamed"}</p>;')).toEqual(["jsxText"]);
    expect(ids('const a = <p>{c && "Hello"}</p>;')).toEqual(["jsxText"]);
    expect(ids('const a = <p>{"Hello " + name}</p>;')).toEqual(["jsxText"]);
    expect(ids('const a = <p>{"Hi" as const}</p>;')).toEqual(["jsxText"]);
    expect(ids('const a = <i title={c ? "Open" : t("close")} />;')).toEqual([
      "jsxAttribute",
    ]);
    expect(ids("const a = <p>{`${ok ? 'Yes' : 'No'}`}</p>;")).toEqual([
      "jsxText",
      "jsxText",
    ]);
  });

  it("does not flag calls, variables or non-letter branches", () => {
    expect(ids('const a = <p>{c ? t("a") : t("b")}</p>;')).toEqual([]);
    expect(ids('const a = <p>{c ? "1" : "—"}</p>;')).toEqual([]);
    expect(ids('const a = <p>{c && "…"}</p>;')).toEqual([]);
    expect(ids("const a = <p>{name}</p>;")).toEqual([]);
  });
});

describe("attributes and option keys", () => {
  it("flags every attribute in the exported set", () => {
    expect(USER_FACING_ATTRIBUTES.size).toBeGreaterThanOrEqual(15);
    for (const attr of USER_FACING_ATTRIBUTES) {
      if (attr === "accessibilityValue") continue;
      expect(ids(`const a = <i ${attr}="Texto" />;`), attr).toEqual([
        "jsxAttribute",
      ]);
    }
  });

  it("covers the @guia-la/ui string props", () => {
    for (const attr of [
      "description",
      "actionLabel",
      "retryLabel",
      "message",
      "hint",
      "error",
      "trailingAccessibilityLabel",
    ]) {
      expect(USER_FACING_ATTRIBUTES.has(attr), attr).toBe(true);
    }
    expect(USER_FACING_ATTRIBUTES.has("helperText")).toBe(false);
    expect(USER_FACING_ATTRIBUTES.has("errorMessage")).toBe(false);
  });

  it("flags accessibilityValue text", () => {
    expect(
      ids('const a = <i accessibilityValue={{ text: "50 percent" }} />;'),
    ).toEqual(["jsxAttribute"]);
    expect(
      ids("const a = <i accessibilityValue={{ now: 5, max: 10 }} />;"),
    ).toEqual([]);
  });

  it("flags navigator option keys in options objects", () => {
    expect(NAVIGATOR_OPTION_KEYS.has("headerTitle")).toBe(true);
    for (const key of NAVIGATOR_OPTION_KEYS) {
      expect(
        ids(`const a = <S.Screen options={{ ${key}: "Home" }} />;`),
        key,
      ).toEqual(["optionKey"]);
    }
    expect(
      ids('const a = <S screenOptions={{ headerTitle: "Home" }} />;'),
    ).toEqual(["optionKey"]);
    expect(ids('const a = <S options={() => ({ title: "Home" })} />;')).toEqual(
      ["optionKey"],
    );
    expect(ids('nav.setOptions({ title: "Home" });')).toEqual(["optionKey"]);
    expect(ids('const a = <S options={{ title: t("home") }} />;')).toEqual([]);
    expect(ids('const data = { title: "Home" };')).toEqual([]);
  });
});

describe("JSX child escape and positions", () => {
  it("honours a braced eslint-disable comment before JSX text", () => {
    const src = [
      "const a = (",
      "  <div>",
      "    {/* eslint-disable-next-line i18n/no-user-facing-literal -- brand */}",
      "    Guia.la",
      "  </div>",
      ");",
    ].join("\n");
    expect(lint(src)).toEqual([]);
  });

  it("reports the first line of multiline text", () => {
    const [m] = lint("const a = (\n  <p>\n    Oi\n  </p>\n);");
    expect(m?.line).toBe(3);
  });
});

describe("eslint.config.js wiring", () => {
  const eslint = new ESLint({
    cwd: new URL("../../", import.meta.url).pathname,
  });
  const rule = async (path: string) => {
    const [r] = await eslint.lintText("export const A = () => <p>Oi</p>;\n", {
      filePath: path,
    });
    return (r?.messages ?? []).filter(
      (m) => m.ruleId === "i18n/no-user-facing-literal",
    );
  };

  it("enforces on app and ui source", async () => {
    expect(await rule("apps/app/src/components/x.tsx")).toHaveLength(1);
    expect(await rule("packages/ui/src/components/x.tsx")).toHaveLength(1);
  }, 60_000);

  it("skips tests and stories", async () => {
    expect(await rule("apps/app/src/components/x.test.tsx")).toHaveLength(0);
    expect(await rule("packages/ui/src/components/x.stories.tsx")).toHaveLength(
      0,
    );
  }, 60_000);
});
