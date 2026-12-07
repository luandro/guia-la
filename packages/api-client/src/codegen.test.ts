// Generated-surface guard (07-4d): operations.gen.ts is exactly what
// buildOpenApi() renders to in memory, so generation never depends on the
// order another snapshot wrote the committed document in. openapi.test.ts is
// the only test that checks the committed JSON.
import { existsSync } from "node:fs";
import { buildOpenApi, stableJson } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import rootPackage from "../../../package.json";
import { renderOperations } from "./codegen";

/** On a clean generation run the file may not exist yet; -u creates it. */
function assertCommittedUnlessGenerating(file: URL): void {
  if (process.env.API_GENERATE === "1") return;
  expect(existsSync(file), "run pnpm api:generate").toBe(true);
}

describe("operations codegen", () => {
  it("renders operations.gen.ts from the in-memory OpenAPI document", async () => {
    assertCommittedUnlessGenerating(
      new URL("./operations.gen.ts", import.meta.url),
    );
    const document: unknown = JSON.parse(stableJson(buildOpenApi()));
    await expect(renderOperations(document)).toMatchFileSnapshot(
      "./operations.gen.ts",
    );
  });

  it("api:generate regenerates both files in one run", () => {
    const tokens = (rootPackage.scripts["api:generate"] ?? "").split(/\s+/);
    // The two existsSync assertions step aside for a first generation.
    expect(tokens).toContain("API_GENERATE=1");
    // Nothing reads the committed document any more, so serial runs are unneeded.
    expect(tokens).not.toContain("--no-file-parallelism");
    expect(tokens).toContain("packages/contracts/src/openapi.test.ts");
    expect(tokens).toContain("packages/api-client/src/codegen.test.ts");
    // `-u, --update [type]` takes an optional value: a test file right after
    // the bare flag becomes the update type and is never run, so that
    // generated file silently stops being regenerated.
    for (const [index, token] of tokens.entries()) {
      if (!token.endsWith(".test.ts")) continue;
      expect(
        ["-u", "--update"],
        `${token} follows a bare update flag`,
      ).not.toContain(tokens[index - 1]);
    }
  });
});
