// Generated-surface guard (07-4d): operations.gen.ts is exactly what the
// committed OpenAPI document renders to.
import { existsSync, readFileSync } from "node:fs";
import { buildOpenApi, stableJson } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import { renderOperations } from "./codegen";

/** The committed document; on a clean generation run it may not exist yet. */
function committedOpenApi(): unknown {
  try {
    return JSON.parse(
      readFileSync(
        new URL("../../contracts/openapi.json", import.meta.url),
        "utf8",
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    // First generation: build the same document in memory so `api:generate`
    // does not depend on the order the two snapshot files run in.
    return JSON.parse(stableJson(buildOpenApi()));
  }
}

describe("operations codegen", () => {
  it("renders operations.gen.ts from the committed OpenAPI document", async () => {
    expect(
      existsSync(new URL("./operations.gen.ts", import.meta.url)),
      "run pnpm api:generate",
    ).toBe(true);
    await expect(renderOperations(committedOpenApi())).toMatchFileSnapshot(
      "./operations.gen.ts",
    );
  });
});
