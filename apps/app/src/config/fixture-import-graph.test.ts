import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { DESTINATION_IDS } from "@guia-la/core/identity";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".cjs", ".mjs"]);

/** Follow every static/dynamic relative import, not just profile entry text. */
function fixtureImportGraph(entry: string): Set<string> {
  const visited = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop();
    if (file === undefined || visited.has(file)) continue;
    visited.add(file);
    if (!SOURCE_EXTENSIONS.has(extname(file))) continue;
    const source = readFileSync(file, "utf8");
    for (const specifier of moduleSpecifiers(source)) {
      if (
        specifier === "@guia-la/fixtures" ||
        specifier.startsWith("@guia-la/fixtures/")
      ) {
        throw new Error(
          `Fixture self-package import ${specifier} is forbidden in profiles; use explicit relative imports (${file})`,
        );
      }
      if (!specifier.startsWith(".")) continue;
      const imported = resolveModule(dirname(file), specifier);
      if (imported === null) {
        throw new Error(`Cannot resolve ${specifier} imported by ${file}`);
      }
      pending.push(imported);
    }
  }
  return visited;
}

function moduleSpecifiers(source: string): string[] {
  const patterns = [
    /\b(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  return patterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => match[1]),
  );
}

function resolveModule(importerDir: string, specifier: string): string | null {
  const base = resolve(importerDir, specifier);
  const candidates = [
    base,
    ...[".ts", ".tsx", ".js", ".cjs", ".mjs", ".json"].map(
      (extension) => `${base}${extension}`,
    ),
    ...["index.ts", "index.tsx", "index.js"].map((file) => resolve(base, file)),
  ];
  return (
    candidates.find(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    ) ?? null
  );
}

describe("per-profile fixture import graph", () => {
  it.each(DESTINATION_IDS)(
    "%s includes only its own JSON through every transitive import",
    (id) => {
      const entry = resolve(
        repoRoot,
        `packages/fixtures/src/profiles/${id}.ts`,
      );
      const graph = fixtureImportGraph(entry);
      const jsonFiles = [...graph].filter((file) => extname(file) === ".json");
      expect(jsonFiles.length).toBeGreaterThan(0);
      for (const file of jsonFiles) {
        expect(
          relative(repoRoot, file).startsWith(`packages/fixtures/${id}/`),
        ).toBe(true);
      }
    },
  );
});
