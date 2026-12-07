// Generated-surface guard (07-4d): operations.gen.ts is exactly what
// buildOpenApi() renders to in memory, so generation never depends on the
// order another snapshot wrote the committed document in. openapi.test.ts is
// the only test that checks the committed JSON.
import { existsSync } from "node:fs";
import { buildOpenApi, stableJson } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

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
});
