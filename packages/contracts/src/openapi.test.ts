// Generated-surface guard (07-4d): the OpenAPI document is a pure function of
// the contracts and OPERATIONS; the committed file must match it exactly.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import packageJson from "../package.json";
import { ERROR_CODES } from "./envelope";
import { buildOpenApi, stableJson } from "./openapi";
import { OPERATIONS } from "./operations";

interface ErrorCodeSchema {
  properties?: { code?: { enum?: string[] } };
}
interface Document {
  openapi: string;
  info: { version: string };
  paths: Record<string, Record<string, { operationId: string }>>;
  components: {
    schemas: Record<string, { properties?: { error?: ErrorCodeSchema } }>;
  };
}

const parse = () => JSON.parse(stableJson(buildOpenApi())) as Document;

describe("OpenAPI document", () => {
  it("matches the committed openapi.json", async () => {
    expect(
      existsSync(new URL("../openapi.json", import.meta.url)),
      "run pnpm api:generate",
    ).toBe(true);
    await expect(stableJson(buildOpenApi())).toMatchFileSnapshot(
      "../openapi.json",
    );
  });

  it("is OpenAPI 3.1, versioned from the package, and names every operation", () => {
    const doc = parse();
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.version).toBe(packageJson.version);
    const ids = Object.values(doc.paths)
      .flatMap((item) => Object.values(item).map((op) => op.operationId))
      .sort();
    expect(ids).toEqual(Object.keys(OPERATIONS).sort());
  });

  it("references the error catalog through one ErrorEnvelope component", () => {
    const doc = parse();
    const code =
      doc.components.schemas.ErrorEnvelope?.properties?.error?.properties?.code
        ?.enum;
    expect(code).toEqual([...ERROR_CODES]);
  });
});
