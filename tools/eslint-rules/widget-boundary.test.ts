import { ESLint } from "eslint";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: ROOT });
const WIDGET = "packages/widgets/places/src/screen.ts";
const WIDGET_TEST = "packages/widgets/places/src/screen.test.ts";
const WIDGET_STORY = "packages/widgets/places/src/screen.stories.ts";
const APP = "apps/app/src/lib/screen.ts";

async function boundaryDiagnostics(filePath: string, source: string) {
  const [result] = await eslint.lintText(source, {
    filePath,
    warnIgnored: true,
  });
  if (!result) throw new Error(`No lint result for ${filePath}`);

  expect(
    result.messages.filter((message) => message.ruleId === null),
    `ESLint must parse and lint ${filePath}`,
  ).toEqual([]);

  return result.messages
    .filter(
      (message) =>
        message.ruleId === "no-restricted-imports" ||
        message.ruleId === "no-restricted-syntax",
    )
    .map(
      (message) =>
        `${relative(ROOT, result.filePath)}:${message.line} ${message.ruleId}`,
    );
}

describe("widget boundary lint", () => {
  it.each([
    ["widget-to-widget import", WIDGET, 'import "@guia-la/widgets-tides";'],
    [
      "deep import into another widget",
      WIDGET,
      'import "@guia-la/widgets-tides/src/screen";',
    ],
    [
      "app import outside generated code",
      APP,
      'import "@guia-la/widgets-tides";',
    ],
    ["wildcard re-export", WIDGET, 'export * from "@guia-la/widgets-tides";'],
    [
      "relative cross-widget import from a test",
      WIDGET_TEST,
      'import "../../tides/src/screen";',
    ],
    ["testing import from production", WIDGET, 'import "@guia-la/testing";'],
    ["node:fs import from production", WIDGET, 'import "node:fs";'],
    ["react-dom import in a widget", WIDGET, 'import "react-dom";'],
    [
      "react-native-web import in a widget",
      WIDGET,
      'import "react-native-web";',
    ],
    [
      "deep react-native import in a widget",
      WIDGET,
      'import "react-native/Libraries/Text/Text";',
    ],
    [
      "all-destinations fixture import from app source",
      APP,
      'import "@guia-la/fixtures";',
    ],
  ])(
    "flags %s",
    async (_name, file, source) => {
      expect(await boundaryDiagnostics(file, source)).toEqual([
        `${file}:1 no-restricted-imports`,
      ]);
    },
    120_000,
  );

  it("flags a dynamic import of another widget", async () => {
    expect(
      await boundaryDiagnostics(
        WIDGET,
        'void import("@guia-la/widgets-tides");',
      ),
    ).toEqual([`${WIDGET}:1 no-restricted-syntax`]);
  }, 120_000);

  it.each([
    [
      "Vitest and Node built-in imports from a widget TSX test",
      "packages/widgets/places/src/screen.test.tsx",
      ['import "vitest";', 'import "node:fs";', 'import "node:path";'].join(
        "\n",
      ),
    ],
    [
      "same-widget relative import from a test",
      WIDGET_TEST,
      'import "./screen";',
    ],
    [
      "same-widget relative import from a story",
      WIDGET_STORY,
      'import "./screen";',
    ],
    ["own package import", WIDGET, 'import "@guia-la/widgets-places";'],
    [
      "testing subpath from a test",
      WIDGET_TEST,
      'import "@guia-la/testing/render";',
    ],
    [
      "testing package from a story",
      WIDGET_STORY,
      'import "@guia-la/testing";',
    ],
    [
      "widget import in the generated registry",
      "apps/app/src/generated/registry.ts",
      'import "@guia-la/widgets-tides";',
    ],
    [
      "widget import in a generated route stub",
      "apps/app/src/app/[locale]/(widgets)/widgets/tides/index.tsx",
      'import "@guia-la/widgets-tides";',
    ],
    [
      "widget dependency allowlist",
      WIDGET,
      [
        'import "@guia-la/widget-sdk";',
        'import "@guia-la/ui";',
        'import "@guia-la/core";',
        'import "@guia-la/map";',
        'import "@guia-la/api-client";',
        'import "@guia-la/contracts";',
      ].join("\n"),
    ],
    [
      "the React platform in a widget",
      WIDGET,
      ['import "react";', 'import "react-native";'].join("\n"),
    ],
    ["React in a widget test", WIDGET_TEST, 'import { act } from "react";'],
  ])(
    "allows %s",
    async (_name, file, source) => {
      expect(await boundaryDiagnostics(file, source)).toEqual([]);
    },
    120_000,
  );
});
