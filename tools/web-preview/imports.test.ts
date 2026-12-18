import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * The web-preview comment jobs run `node tools/web-preview/pr-comment.mjs`
 * with no install step. A third-party import would crash the comment jobs,
 * which install nothing, so every specifier must be a `node:` builtin or the
 * sibling `./preview.mjs`.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCES = ["pr-comment.mjs", "preview.mjs"];
const ALLOWED = new Set(["./preview.mjs"]);

/** Every static import/export-from specifier and dynamic import string. */
function specifiersOf(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /(?:^|\n)\s*(?:import|export)\s+(?:[^"'`;]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      found.push(match[1] as string);
    }
  }
  return found;
}

describe("web-preview comment tool imports", () => {
  it.each(SOURCES)(
    "%s imports only node: builtins and ./preview.mjs",
    (file) => {
      const source = readFileSync(resolve(HERE, file), "utf8");
      const specifiers = specifiersOf(source);
      expect(specifiers.length).toBeGreaterThan(0);
      for (const specifier of specifiers) {
        expect(
          specifier.startsWith("node:") || ALLOWED.has(specifier),
          `${file} imports ${specifier}: a third-party import would crash the comment jobs, which install nothing`,
        ).toBe(true);
      }
    },
  );

  it.each(SOURCES)("%s uses no require() call", (file) => {
    const source = readFileSync(resolve(HERE, file), "utf8");
    expect(source).not.toMatch(/\brequire\s*\(/);
  });
});
