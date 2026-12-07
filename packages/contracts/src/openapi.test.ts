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
interface Parameter {
  name: string;
  in: string;
  schema?: { pattern?: string; minimum?: number; maximum?: number };
}
interface Operation {
  operationId: string;
  parameters?: Parameter[];
}
interface Document {
  openapi: string;
  info: { version: string };
  paths: Record<string, Record<string, Operation>>;
  components: {
    schemas: Record<string, { properties?: { error?: ErrorCodeSchema } }>;
  };
}

const parse = () => JSON.parse(stableJson(buildOpenApi())) as Document;

/** The parameters of one operation, by path template and method. */
function parameters(doc: Document, path: string): Parameter[] {
  return doc.paths[path]?.get?.parameters ?? [];
}

describe("OpenAPI document", () => {
  it("matches the committed openapi.json", async () => {
    // -u creates the file on a clean generation run.
    if (process.env.API_GENERATE !== "1") {
      expect(
        existsSync(new URL("../openapi.json", import.meta.url)),
        "run pnpm api:generate",
      ).toBe(true);
    }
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

  it("carries the slug wire pattern and the query numeric bounds", () => {
    const doc = parse();
    const slug = parameters(doc, "/v1/destinations/{slug}").find(
      (p) => p.in === "path" && p.name === "slug",
    );
    expect(slug?.schema?.pattern, "slug pattern").toBeTruthy();
    const pattern = new RegExp(slug!.schema!.pattern!);
    for (const good of ["a", "a-b", "a1-b2"]) {
      expect(pattern.test(good), good).toBe(true);
    }
    for (const bad of [".", "..", "", "A", "a_b", "-a", "a--b"]) {
      expect(pattern.test(bad), bad).toBe(false);
    }

    const boatsLimit = parameters(
      doc,
      "/v1/destinations/{slug}/boats/next",
    ).find((p) => p.in === "query" && p.name === "limit");
    expect(boatsLimit?.schema, "boats limit").toMatchObject({
      minimum: 1,
      maximum: 20,
    });

    const placesLimit = parameters(doc, "/v1/destinations/{slug}/places").find(
      (p) => p.in === "query" && p.name === "limit",
    );
    expect(placesLimit?.schema, "places limit").toMatchObject({
      minimum: 1,
      maximum: 100,
    });
  });
});
