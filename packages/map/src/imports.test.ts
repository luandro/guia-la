import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Metro (the app bundler) does not map "./x.js" to "./x.ts", and this package
// ships TypeScript sources with no build step, so relative runtime imports
// must stay extensionless (same rule as packages/core/src/index.ts).
const srcDir = import.meta.dirname;
const sources = readdirSync(srcDir).filter(
  (name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name),
);

describe("@guia-la/map relative imports", () => {
  it.each(sources)("%s uses extensionless relative imports", (name) => {
    const text = readFileSync(join(srcDir, name), "utf8");
    expect(text).not.toMatch(/from\s+["']\.{1,2}\/[^"']+\.js["']/);
  });
});
