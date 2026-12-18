import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { UI_LOCALES } from "../packages/core/src/index";
import { REQUIRED_LOCALES } from "../tools/i18n-check/i18n-check.mjs";
import { ogLocale } from "../apps/app/src/lib/metadata";

// Repo root relative to this test file, so the guard also runs from a
// disposable copy of the tree (no cwd assumption).
const repoRoot = join(import.meta.dirname, "..");

const S1_ASSERT = "scripts/s1-assert.sh";
const S1_CLUSTER = "scripts/s1-cluster-check.mjs";

function readScript(file: string): string {
  return readFileSync(join(repoRoot, file), "utf8");
}

/**
 * Values of the single-line Bash declaration `LOCALES=("en" "pt-BR" ...)`.
 * Never evaluates the script: only quoted elements separated by whitespace
 * are accepted; anything else is a named syntax error.
 */
function parseBashLocales(source: string, file: string): string[] {
  const declaration = "LOCALES";
  const lines = source.split(/\r?\n/);

  // Count anchored assignment starts independently of the full-line parser:
  // a second assignment like `LOCALES=("en") # override` would be silently
  // ignored by the full-line match while Bash would use it.
  const starts: number[] = [];
  lines.forEach((line, index) => {
    if (line.startsWith(`${declaration}=`)) starts.push(index + 1);
  });
  if (starts.length > 1) {
    throw new Error(
      `${file}: duplicate ${declaration} declarations (${starts.length})`,
    );
  }
  const declarationLine = starts[0];

  // Any other write to LOCALES is a bypass Bash would honour but the
  // single-line parser would not: assignment or append (indented, indexed or
  // after `then`), and declare/typeset/read. Array reads like "${LOCALES[@]}"
  // have no `=` and are not writes. Full-line comments are ignored.
  const assignment = /\bLOCALES\b(?:\[[^\]]*\])?\s*\+?=/;
  const builtin = /\b(?:declare|typeset|read)\b[^\n]*\bLOCALES\b/;
  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    if (line.trim().startsWith("#")) return;
    if (lineNumber === declarationLine) return;
    if (assignment.test(line) || builtin.test(line)) {
      throw new Error(
        `${file}:${lineNumber}: unexpected write to ${declaration} (only one anchored declaration is allowed)`,
      );
    }
  });

  if (declarationLine === undefined) {
    throw new Error(`${file}: missing ${declaration} declaration`);
  }
  const declarationText = lines[declarationLine - 1] ?? "";
  const match = /^LOCALES=\((.*)\)[ \t]*$/.exec(declarationText);
  if (!match) {
    throw new Error(
      `${file}:${declarationLine}: ${declaration} declaration has unexpected syntax or could not be parsed`,
    );
  }
  const inner = match[1]?.trim() ?? "";
  const values: string[] = [];
  let rest = inner;
  while (rest.length > 0) {
    const token = /^(?:"([^"]*)"|'([^']*)')(?:[ \t]+|$)/.exec(rest);
    if (!token) {
      throw new Error(
        `${file}: ${declaration} has unexpected syntax near ${JSON.stringify(rest)}`,
      );
    }
    values.push(token[1] ?? token[2] ?? "");
    rest = rest.slice(token[0].length);
  }
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(
        `${file}: duplicate ${declaration} entry ${JSON.stringify(value)}`,
      );
    }
    seen.add(value);
  }
  return values;
}

/**
 * Values of the single-line JS declaration `const LOCALES = [...];`, parsed
 * as JSON text (no script evaluation).
 */
function parseJsLocales(source: string, file: string): string[] {
  const declaration = "LOCALES";
  const matches = [
    ...source.matchAll(/^const LOCALES\s*=\s*(\[[^\n]*\]);[ \t]*$/gm),
  ];
  if (matches.length === 0) {
    throw new Error(`${file}: missing ${declaration} declaration`);
  }
  if (matches.length > 1) {
    throw new Error(
      `${file}: duplicate ${declaration} declarations (${matches.length})`,
    );
  }
  const literal = matches[0]?.[1] ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(literal);
  } catch (error) {
    throw new Error(
      `${file}: ${declaration} is not parseable JSON (${(error as Error).message})`,
    );
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((value) => typeof value !== "string" || value.length === 0)
  ) {
    throw new Error(
      `${file}: ${declaration} must be an array of non-empty strings`,
    );
  }
  const values = parsed as string[];
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(
        `${file}: duplicate ${declaration} entry ${JSON.stringify(value)}`,
      );
    }
    seen.add(value);
  }
  return values;
}

/**
 * Entries of the JS block `const OG_LOCALES = { ... };`, parsed line by line
 * (no script evaluation). Keys are identifiers or double-quoted strings;
 * values must be double-quoted strings.
 */
function parseOgLocales(source: string, file: string): Record<string, string> {
  const declaration = "OG_LOCALES";
  const matches = [
    ...source.matchAll(/^const OG_LOCALES = \{\r?\n([\s\S]*?)^\};[ \t]*$/gm),
  ];
  if (matches.length === 0) {
    throw new Error(`${file}: missing ${declaration} declaration`);
  }
  if (matches.length > 1) {
    throw new Error(
      `${file}: duplicate ${declaration} declarations (${matches.length})`,
    );
  }
  const body = matches[0]?.[1] ?? "";
  const entries: Array<[string, string]> = [];
  const seen = new Set<string>();
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const entry =
      /^(?:"([^"]+)"|([A-Za-z_$][A-Za-z0-9_$]*))\s*:\s*"([^"]*)"\s*,?$/.exec(
        trimmed,
      );
    if (!entry) {
      throw new Error(
        `${file}: ${declaration} has unparsed entry ${JSON.stringify(trimmed)}`,
      );
    }
    const key = entry[1] ?? entry[2] ?? "";
    const value = entry[3] ?? "";
    if (seen.has(key)) {
      throw new Error(
        `${file}: duplicate ${declaration} key ${JSON.stringify(key)}`,
      );
    }
    seen.add(key);
    entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

describe("locale parity", () => {
  it("catalog checker matches core", () => {
    expect(
      REQUIRED_LOCALES,
      "tools/i18n-check/i18n-check.mjs REQUIRED_LOCALES",
    ).toEqual([...UI_LOCALES]);
  });

  it("S1 page locales match core", () => {
    const locales = parseBashLocales(readScript(S1_ASSERT), S1_ASSERT);
    expect(locales, `${S1_ASSERT} LOCALES`).toEqual([...UI_LOCALES]);
  });

  it("S1 cluster locales match core", () => {
    const locales = parseJsLocales(readScript(S1_CLUSTER), S1_CLUSTER);
    expect(locales, `${S1_CLUSTER} LOCALES`).toEqual([...UI_LOCALES]);
  });

  it("S1 territories match app metadata", () => {
    const map = parseOgLocales(readScript(S1_CLUSTER), S1_CLUSTER);
    expect(map, `${S1_CLUSTER} OG_LOCALES`).toEqual(
      Object.fromEntries(
        UI_LOCALES.map((locale) => [locale, ogLocale(locale)]),
      ),
    );
  });

  it("rejects a duplicate Bash declaration hidden by a trailing comment", () => {
    const source = [
      'LOCALES=("en" "pt-BR" "es" "fr" "nl" "de")',
      'LOCALES=("en") # override',
      "",
    ].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /duplicate/,
    );
  });

  // Bash can write LOCALES in more ways than a column-0 `LOCALES=` start.
  // A bypass on line 2 must be reported by file and line, never silently
  // ignored while Bash would use it.
  const validDeclaration = 'LOCALES=("en" "pt-BR" "es" "fr" "nl" "de")';

  it.each([
    ["indented reassignment", '  LOCALES=("en")'],
    ["append assignment", 'LOCALES+=("it")'],
    ["indexed assignment", 'LOCALES[6]="it"'],
    ["declare builtin", "declare -a LOCALES=(en)"],
    ["read builtin", "read -r -a LOCALES"],
    ["one-line conditional assignment", 'if true; then LOCALES=("en"); fi'],
  ])("rejects a Bash LOCALES bypass: %s", (_name, bypass) => {
    const source = [validDeclaration, bypass, ""].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:2.*LOCALES/,
    );
  });

  it("strips Bash comments outside quotes before matching LOCALES", () => {
    const source = [
      'LOCALES=("en" "pt-BR" "es" "fr" "nl" "de" "#keep") # comment',
      '# LOCALES=("it")',
      '  # LOCALES=("de")',
      "",
    ].join("\n");
    expect(parseBashLocales(source, "scripts/s1-assert.sh")).toEqual([
      "en",
      "pt-BR",
      "es",
      "fr",
      "nl",
      "de",
      "#keep",
    ]);
  });

  it("names a multiline Bash LOCALES declaration as unparseable", () => {
    const source = [
      "LOCALES=(",
      '  "en" "pt-BR" "es" "fr" "nl" "de"',
      ")",
      "",
    ].join("\n");
    expect(() => parseBashLocales(source, "scripts/s1-assert.sh")).toThrow(
      /scripts\/s1-assert\.sh:1.*LOCALES.*(?:unparseable|multiline)/,
    );
  });

  it("ignores a JS block-commented LOCALES declaration and rejects the multiline live declaration", () => {
    const source = [
      "/*",
      'const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];',
      "*/",
      "const LOCALES = [",
      '  "en",',
      '  "pt-BR",',
      '  "es",',
      '  "fr",',
      '  "nl",',
      '  "de",',
      "];",
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(
      /scripts\/s1-cluster-check\.mjs.*LOCALES.*(?:unparseable|multiline)/,
    );
  });

  it("names a multiline JS LOCALES declaration as unparseable", () => {
    const source = [
      "const LOCALES = [",
      '  "en",',
      '  "pt-BR",',
      '  "es",',
      '  "fr",',
      '  "nl",',
      '  "de",',
      "];",
      "",
    ].join("\n");
    expect(() =>
      parseJsLocales(source, "scripts/s1-cluster-check.mjs"),
    ).toThrow(
      /scripts\/s1-cluster-check\.mjs.*LOCALES.*(?:unparseable|multiline)/,
    );
  });

  it("ignores a JS block-commented OG_LOCALES block", () => {
    const source = [
      "/*",
      "const OG_LOCALES = {",
      '  en: "en_US",',
      '  "pt-BR": "pt_BR",',
      '  es: "es_ES",',
      '  fr: "fr_FR",',
      '  nl: "nl_NL",',
      '  de: "de_DE",',
      "};",
      "*/",
      "const OG_LOCALES = {",
      '  en: "en_GB",',
      '  "pt-BR": "pt_BR",',
      '  es: "es_ES",',
      '  fr: "fr_FR",',
      '  nl: "nl_NL",',
      '  de: "de_DE",',
      "};",
      "",
    ].join("\n");
    expect(parseOgLocales(source, "scripts/s1-cluster-check.mjs")).toEqual({
      en: "en_GB",
      "pt-BR": "pt_BR",
      es: "es_ES",
      fr: "fr_FR",
      nl: "nl_NL",
      de: "de_DE",
    });
  });
});
